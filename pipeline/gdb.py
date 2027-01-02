"""Chosen columns of one table in a zipped Esri file geodatabase on a web server, read as a stream.

Only the part of the zip that holds the table is asked for. It is unpacked in memory, a row at a time, and the other columns are
stepped over: they are never turned into text, kept or written. Numbers, texts and points only. Compressed tables (.sdc) are closed
and cannot be read. The format is described by Even Rouault: https://github.com/rouault/dump_gdbtable/wiki/FGDB-Spec"""

import math
import re
import struct
import urllib.request
import zlib

from . import sources

STRING, OID, SHAPE, BINARY, UUID, GLOBAL, XML = 4, 6, 7, 8, 10, 11, 12
SIZES = {0: "<h", 1: "<i", 2: "<f", 3: "<d", 5: "<d", 13: "<q", 14: "<d", 15: "<d"}
STEP = 1 << 20


class Remote:
    """Pieces of a file on a server. got counts the bytes that came."""

    def __init__(self, url, agent):
        self.url, self.agent, self.got = url, agent, 0

    def open(self, asked):
        request = urllib.request.Request(self.url, headers={**self.agent, "Range": f"bytes={asked}"})
        answer = urllib.request.urlopen(request, timeout=120, context=sources.CERTIFICATES)
        if answer.status != 206:
            raise ValueError("this server only gives the whole file")
        return answer

    def piece(self, asked):
        with self.open(asked) as answer:
            data = answer.read()
            self.got += len(data)
            return data, int(answer.headers["Content-Range"].split("/")[1])


def members(remote):
    """{name: (where, packed size, method, size)} of a zip file, from the list at its end."""
    tail, total = remote.piece("-65536")
    at = tail.rindex(b"PK\5\6")
    count, size, where = struct.unpack("<HII", tail[at + 10 : at + 20])
    first = total - len(tail)
    data = tail[where - first :] if where >= first else remote.piece(f"{where}-{where + size - 1}")[0]
    out, p = {}, 0
    for _ in range(count):
        method = struct.unpack("<H", data[p + 10 : p + 12])[0]
        packed, size = struct.unpack("<II", data[p + 20 : p + 28])
        name, extra, comment = struct.unpack("<HHH", data[p + 28 : p + 34])
        where = struct.unpack("<I", data[p + 42 : p + 46])[0]
        out[data[p + 46 : p + 46 + name].decode()] = (where, packed, method, size)
        p += 46 + name + extra + comment
    return out


def unpacked(remote, where, packed, method):
    """The bytes of one file in the zip, in pieces."""
    head = remote.piece(f"{where}-{where + 29}")[0]
    start = where + 30 + sum(struct.unpack("<HH", head[26:30]))
    inflate = zlib.decompressobj(-15) if method == 8 else None
    with remote.open(f"{start}-{start + packed - 1}") as answer:
        while data := answer.read(STEP):
            remote.got += len(data)
            yield inflate.decompress(data) if inflate else data
    if inflate:
        yield inflate.flush()


class Stream:
    """Reads on through pieces of bytes, and forgets what was read."""

    def __init__(self, pieces):
        self.pieces, self.data, self.at = iter(pieces), b"", 0

    def take(self, n):
        """The next n bytes, or b"" when there are not that many left."""
        have = len(self.data) - self.at
        if have < n:
            parts = [self.data[self.at :]]
            while have < n:
                piece = next(self.pieces, None)
                if piece is None:
                    return b""
                parts.append(piece)
                have += len(piece)
            self.data, self.at = b"".join(parts), 0
        self.at += n
        return self.data[self.at - n : self.at]


def varint(data, at):
    """(number, where the next thing is)"""
    value = shift = 0
    while True:
        byte = data[at]
        at += 1
        value |= (byte & 127) << shift
        shift += 7
        if byte < 128:
            return value, at


def fields(data):
    """([(name, type, may be empty, more)], whether texts are UTF-8) from the part that describes the columns. more: the map system
    of a shape, its origin and its scale."""
    flags, count = struct.unpack("<IH", data[4:10])
    out, p = [], 10
    for _ in range(count):
        size = 2 * data[p]
        name = data[p + 1 : p + 1 + size].decode("utf-16-le")
        p += 1 + size
        p += 1 + 2 * data[p]  # the name for people to read
        kind, more = data[p], None
        p += 1
        if kind == OID:
            p += 2
            continue  # not in the rows
        flag = data[p + 1]
        if kind == STRING:
            flag = data[p + 4]
            size, p = varint(data, p + 5)
            p += size if flag & 4 else 0
        elif kind == SHAPE:
            size = struct.unpack("<H", data[p + 2 : p + 4])[0]
            system = data[p + 4 : p + 4 + size].decode("utf-16-le")
            p += 4 + size
            extra = bool(data[p] & 2) + bool(data[p] & 4)
            more = system, *struct.unpack("<ddd", data[p + 1 : p + 25])
            p += 1 + 24 + 16 * extra + 8 + 8 * extra + 32
            # What follows differs between versions: some more limits, then a zero and the number of grids.
            while not (data[p] == 0 and data[p + 1] in (1, 2, 3) and data[p + 2 : p + 5] == b"\0\0\0"):
                p += 8
            p += 5 + 8 * data[p + 1]
        elif kind in (BINARY, UUID, GLOBAL, XML):
            p += 2
        elif kind in SIZES:
            p += 3 + data[p + 2]
        else:
            raise ValueError(f"column {name} is of a type this reader does not know: {kind}")
        out.append((name, kind, bool(flag & 1), more))
    return out, bool(flags & 0x100)


def rows(stream, wanted):
    """Yields {column: text or number, "x", "y"} for each row: only the wanted columns, and the place as longitude and latitude."""
    head = stream.take(40)
    version, count = struct.unpack("<II", head[:8])
    if version != 3 or struct.unpack("<Q", head[32:40])[0] != 40:
        raise ValueError("a geodatabase this reader does not know")
    columns, wide = fields(stream.take(struct.unpack("<I", stream.take(4))[0]))
    there = {name for name, *_ in columns}
    if gone := [w for w in wanted if w not in there]:
        raise ValueError(f"the source no longer has {gone}")
    system, left, bottom, scale = next(more for _, kind, _, more in columns if kind == SHAPE)
    to_degrees, wanted = inverse(system), set(wanted)
    flags, seen = (sum(c[2] for c in columns) + 7) // 8, 0
    while seen < count and (size := stream.take(4)):
        size = struct.unpack("<i", size)[0]
        data = stream.take(abs(size))
        if len(data) < abs(size):
            break
        if size <= 0:  # a row that was deleted
            continue
        seen += 1
        row, p, bit = {}, flags, 0
        for name, kind, may_be_empty, _ in columns:
            if may_be_empty:
                empty = data[bit >> 3] >> (bit & 7) & 1
                bit += 1
                if empty:
                    continue
            if kind in SIZES:
                if name in wanted:
                    row[name] = struct.unpack_from(SIZES[kind], data, p)[0]
                p += struct.calcsize(SIZES[kind])
            elif kind in (UUID, GLOBAL):
                p += 16
            else:
                length, p = varint(data, p)
                if kind == STRING and name in wanted:
                    row[name] = data[p : p + length].decode("utf-8" if wide else "utf-16-le", "replace")
                elif kind == SHAPE and length > 2:
                    x, q = varint(data, varint(data, p)[1])
                    y, _ = varint(data, q)
                    if x and y:
                        row["x"], row["y"] = to_degrees((x - 1) / scale + left, (y - 1) / scale + bottom)
                p += length
        yield row
    if seen < count:
        raise ValueError(f"the table ends after {seen} of {count} rows")


def inverse(system):
    """A function from the map's own x, y to longitude, latitude. Degrees, or a Lambert cone as Connecticut uses."""
    if system.startswith("GEOGCS"):
        return lambda x, y: (x, y)
    if "Lambert_Conformal_Conic" not in system:
        raise ValueError(f"cannot read places in {system[:60]} yet")

    def number(name):
        return float(re.search(rf'PARAMETER\["{name}",([-\d.]+)\]', system, re.I)[1])

    unit = float(re.findall(r'UNIT\["[^"]+",([-\d.]+)\]', system)[-1])
    a, flat = (float(v) for v in re.search(r'SPHEROID\["[^"]+",([\d.]+),([\d.]+)\]', system).groups())
    e = math.sqrt(2 / flat - 1 / flat**2)

    def m(p):
        return math.cos(p) / math.sqrt(1 - (e * math.sin(p)) ** 2)

    def t(p):
        return math.tan(math.pi / 4 - p / 2) / ((1 - e * math.sin(p)) / (1 + e * math.sin(p))) ** (e / 2)

    one, two = math.radians(number("Standard_Parallel_1")), math.radians(number("Standard_Parallel_2"))
    east, north, middle = number("False_Easting"), number("False_Northing"), number("Central_Meridian")
    n = math.log(m(one) / m(two)) / math.log(t(one) / t(two))
    f = m(one) / (n * t(one) ** n)
    far = a * f * t(math.radians(number("Latitude_Of_Origin"))) ** n

    def degrees(x, y):
        x, y = (x - east) * unit, far - (y - north) * unit
        s = (math.hypot(x, y) / (a * f)) ** (1 / n)
        p = math.pi / 2 - 2 * math.atan(s)
        for _ in range(5):
            p = math.pi / 2 - 2 * math.atan(s * ((1 - e * math.sin(p)) / (1 + e * math.sin(p))) ** (e / 2))
        return math.degrees(math.atan2(x, y) / n) + middle, math.degrees(p)

    return degrees


def table(url, wanted, agent):
    """(the rows of the largest table in the zip, the remote file, which counts what came)."""
    remote = Remote(url, agent)
    tables = {n: m for n, m in members(remote).items() if re.search(r"\.gdbtable(\.sdc)?$", n)}
    name = max(tables, key=lambda n: tables[n][3])
    if name.endswith(".sdc"):
        raise ValueError("a compressed geodatabase: only Esri's own programs read it")
    where, packed, method, _ = tables[name]
    return rows(Stream(unpacked(remote, where, packed, method)), wanted), remote
