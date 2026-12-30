# The car against real figures

`npm run figures` on a flat road, tyres warm, every assist on. Public figures for cars of 2014 to 2025 vary a
lot and few are official, so the tests (`tests/car.test.ts`) check ranges, not single numbers.

| | Ours | Real, as published | Source |
|---|---|---|---|
| 0 to 100 km/h | 2.5 s | 2.0 to 2.8 s, mostly 2.6 | [1], [2] |
| 0 to 200 km/h | 4.5 s | 3.9 to 5.5 s, mostly 4.5 | [1], [2] |
| 0 to 300 km/h | 8.9 s | 8.4 to 10.6 s | [1], [2] |
| Top speed | 345 km/h | about 330 to 360 on fast circuits | [3], [4] |
| 100 km/h to 0 | 18.7 m | 15 to 17 m | [1] |
| 200 km/h to 0 | 54 m | 55 to 65 m | [1] |
| 320 to 84 km/h | 84 m, 1.7 s | 122 to 140 m, 2.6 s, into a corner | [4], [5] |
| Hardest braking | 6.6 g | 5 to 6.7 g | [4], [5] |
| Cornering at 80, 150, 250 km/h | 2.0, 2.9, 4.5 g | up to about 6 g in the fastest corners | [6] |

The 320 to 84 stop is shorter than the real one because ours is a straight line at the limit of ABS; a
driver eases off the brake while turning in. In a lap the scripted driver sees up to 6.2 g sideways at about 290 km/h
on a banked road.

Starting values for mass, sizes, tyre peaks and load sensitivity come from Perantoni and Limebeer, "Optimal
control for a Formula One car with variable parameters" (2014), appendix B [7]: friction 1.80 at 2000 N and
1.45 at 6000 N, best slip angle 8 to 9 degrees. Ours is grippier, for wider modern tyres, and keeps more grip in a slide on purpose.
Mass, wheelbase and width follow the published 2022 to 2025 limits (798 kg, 3600 mm, 2000 mm) [8].

1. https://motorsportexplained.com/f1-accelerate-decelerate/
2. https://flowracers.com/?p=6376
3. https://www.autosport.com/f1/news/150934/how-fast-is-an-f1-car-top-speeds-of-f1-and-more
4. https://f1grandprix.motorionline.com/en/formula-1-gp-italia-brembo-analizza-limpegno-dei-sistemi-frenanti-sul-tracciato-di-monza/
5. https://thebrakereport.com/brembo-says-monza-toughest-on-brakes/
6. https://en.wikipedia.org/wiki/Formula_One_car
7. https://ora.ox.ac.uk/objects/uuid:db0437cc-0b4f-495d-96d5-524ea4bfda5e
8. https://autos.yahoo.com/fia-unveils-nimble-car-details-133007658.html

The figures were read from search summaries and not every page was opened, so a figure may belong to the page next to
the one it is listed with.
