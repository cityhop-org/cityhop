// What time it is where the rider is. Counties do not change their time zone within themselves, or hardly, so their Census code is enough: the
// state says it, and the counties that differ from most of their state are named. Where a county is split, the zone of most of its towns counts.
// The borders are those of 49 CFR part 71. The browser knows the rules for summer time.
const STATES: Record<string, string> = {
  'America/New_York': '09 10 11 12 13 18 21 23 24 25 26 33 34 36 37 39 42 44 45 50 51 54',
  'America/Chicago': '01 05 17 19 20 22 27 28 29 31 38 40 46 47 48 55',
  'America/Denver': '08 16 30 35 49 56',
  'America/Phoenix': '04',
  'America/Los_Angeles': '06 32 41 53',
  'America/Anchorage': '02',
  'Pacific/Honolulu': '15',
  'America/Puerto_Rico': '72 78',
};
const COUNTIES: Record<string, string> = {
  'America/New_York':
    '01113 47001 47009 47011 47013 47019 47025 47029 47057 47059 47063 47065 47067 47073 47089 47091 47093 47105 47107 47121 47123 47129 47139 47143 47145 47151 47155 47163 47171 47173 47179',
  'America/Chicago':
    '12005 12013 12033 12059 12063 12091 12113 12131 12133 18051 18073 18089 18091 18111 18123 18127 18129 18147 18149 18163 18173 21001 21003 21007 21009 21027 21031 21033 21035 21039 21047 21053 21055 21057 21059 21061 21075 21083 21085 21087 21091 21099 21101 21105 21107 21139 21141 21143 21145 21149 21157 21169 21171 21177 21183 21207 21213 21219 21221 21225 21227 21233 26043 26053 26071 26109',
  'America/Denver':
    '04001 20071 20075 20181 20199 31005 31007 31013 31029 31033 31045 31049 31057 31069 31075 31091 31101 31105 31123 31135 31157 31161 31165 38001 38007 38011 38025 38033 38037 38041 38087 38089 41045 46007 46019 46031 46033 46041 46047 46055 46063 46071 46081 46093 46102 46103 46105 46117 46137 48141 48229',
  'America/Los_Angeles': '16009 16017 16021 16035 16049 16055 16057 16061 16069 16079',
};
const find = (list: Record<string, string>, code: string) =>
  Object.keys(list).find((zone) => list[zone].split(' ').includes(code));
// code: of a county, or null in New York, which is a town of its own.
export const zoneOf = (code: string | null) =>
  (code && (find(COUNTIES, code) ?? find(STATES, code.slice(0, 2)))) ?? 'America/New_York';
// Hours since midnight there, as a number.
export function hourIn(zone: string, at = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      hour: 'numeric',
      minute: 'numeric',
    }),
    of = (type: string) => Number(parts.formatToParts(at).find((p) => p.type === type)?.value ?? 0);
  return (of('hour') % 24) + of('minute') / 60;
}
