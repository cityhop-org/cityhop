# Making buildings look like the real ones

The plan, not what runs today. The game shows it under Menu, How it works, What's next (`web/src/goal.js`).

**The idea:** send facts, not pictures. A building is a few numbers, and the browser draws the brick and the windows. Better facts cost a few bytes. Pictures cost thousands.

```mermaid
flowchart LR
  L["Laser scans<br/>USGS"] -.-> M["Measure height<br/>and roof shape"]
  A["Aerial photos<br/>USGS"] --> C["Pick roof and<br/>ground colours"]
  P["Street photos<br/>Mapillary"] -.-> AI["AI picks wall material<br/>from a fixed list"]
  O["Objects in photos<br/>Mapillary"] -.-> S["Type, spot, direction"]
  H["People"] -.-> U["Special models"]
  M -.-> B["Facts per building<br/>come with the square"]
  C --> B
  AI -.-> B
  S -.-> N["Street objects<br/>only squares near you"]
  B --> D["Your browser draws it"]
  N -.-> D
  U -.->|"only when close"| D
```

Solid lines run today, for the places that have aerial photos. Dotted lines are planned.

Street objects run in two test areas: ten blocks around Madison Square in New York, and Solana Beach, where the file is not online yet.
`pipeline/mapillary.py` makes them. It keeps lights, poles, signals, bins, hydrants and the signs we can draw, moves those that the camera saw over the roadway to the kerb,
turns them along the nearest street and leaves out what was last seen too long ago. One-way signs are left out: the data does not say which street they mean.

Heights and roofs from laser scans run in one test area, Solana Beach, where the file is not online yet. `pipeline/laser.py` makes them.
It lays each outline on what the scan shows standing there, since outlines are often a metre or two off, then measures the walls and how the roof
slopes. 2,759 of 2,961 buildings got a height, in 7 KB. Checked in four squares of New York, where heights are known: half are within 0.6 m, and 9 of 10
within 1.7 m for buildings of 10 to 20 m. Towers over 50 m are worse, half within 3 m, because a tower with steps has more than one height.
A building the scan does not show clearly, or that is newer than the scan, keeps its estimate. New York itself does not use this.

## Three kinds of building

| | For | What is sent |
|---|---|---|
| Recipe | almost all | height, roof, material, colour: a few bytes |
| Recipe and a part | a mural, a dome, an odd sign | the recipe and one small part or picture |
| Own model | landmarks | a 3D model, only when you are near |

## What is drawn from how far

| | Far | Medium | Close |
|---|---|---|---|
| Height, roof shape, roof colour | yes | yes | yes |
| Wall colour, windows | | yes | yes |
| Brick pattern, street lights, signs, bins | | | yes |

## Rules

- **Beside the map, not in it.** A county's squares share one pack, so changing one street light would mean a new pack for everyone. New facts go in their own small files, as water and homes sold do.
- **Each source keeps its own file**, because licences differ. Mapillary's photos are CC BY-SA and need credit. USGS data is public domain.
- **Keep the answer, not the photo.** No street photos are stored or sent to riders.
- **Not sure means not changed.** The estimate stays where there is no photo or the AI doubts.

## Where each source works

Counted on 1 January 2027, for buildings with a photo within 40 m that faces them. Trees or cars may still be in the way.

| | Buildings | With a street photo | Objects found |
|---|---|---|---|
| Midtown Manhattan | 7,500 | 70% | 47,525 |
| Solana Beach, California | 4,968 | 5% | 4,306 |

So street photos suit dense cities. Laser scans suit suburbs: all six places we looked up had one.
