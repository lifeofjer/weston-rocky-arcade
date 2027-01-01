# Weston and Rocky Arcade

Pixel arcade games built by Weston and Rocky. Every game is one HTML file in `games/`.

## Run
```
npm install
npm start
```
Then open `http://localhost:8080`. Railway deploys the same Node server (`Dockerfile`) on `$PORT`.

## Play together
Reusable WebSocket rooms live at `/play`. Vegas 24, Race City 3D, Rail City 3D and Crash Test 3D use `shared/play-together.js`.

### Vegas 24
Open [the garage](games/vegas-24.html) and pick a team, paint color, number and car class. Quick Race runs for five laps. In Vegas 24, one minute of play advances the race clock one hour.

- Walk with the arrows, WASD or touch stick. Use the action buttons or E to get in the car. Hold up, W or Gas to reach the grid.
- The car follows the bend. Move left or right to pass, tuck in behind another car to draft and save fuel, and brake with down, S or Space.
- Press P or tap Pit stop to request service. The crew calls you in automatically for a driver change after three minutes. Choose who drives next. While your teammate races, watch, visit the van or skip ahead in solo play.
- For two players, create a room in the garage. The other driver joins with the code. Both drivers go to the grid. The host runs the clock, ten AI cars and both player cars.
- Run `npm run test:vegas24` with Chrome or Chromium installed. Set `CHROME` for a custom executable, `VEGAS_SHOTS` for a screenshot directory and `VEGAS_CARD=1` to refresh the arcade thumbnail.

The fixed-step physics, AI, pit stops and HUD data are in `games/vegas-24-kit.js`. Track geometry and racing lines live in `games/vegas-24-oval.js`.

## Add a game
1. Drop `games/<name>.html` in the repo.
2. Add a card for it in `index.html`.
3. Push. Railway rebuilds from the `Dockerfile`.

## Games
- **Turbo Tap Racers**: two-player tap race. Left Shift vs Right Shift, 10 seconds, pick your car.
- **Rail City 3D**: free-roam city, play-together rooms, police Volt Wedge trucks, City Control (host-synced traffic, tornado, snow), cat garage rescue, freight train crashes.
- **Crash Test 3D**: crash lab for Weston. Head-on, wall, train, spikes, parked cars. Vertex crumple, dummies, slow-mo replay, crash report. 2015 Ram Power Wagon is Dad's truck. Play-together rooms share the wreck.
- **Race City 3D**: Weston's favorite city (Utah / California / Las Vegas) plus cat life. Keep racing, trains, and the flying roadster. Walk the orange tabby, climb house stairs, buy any car for 20 coins (Volt Sky Roadster flies and grips walls), ride buses, shop inside Bullseye Mart, buy Palm Villa at Nest Realty, move with a Haul-It truck, and watch fire trucks follow the roads. Christmas snow and presents in season. Split-screen 2-player. Play-together rooms. iPad fly/grip buttons included.
- **Cat Life City 3D**: Weston's friendly city life. Walk the orange tabby, climb real stairs to a second floor, save 20 coins for any car (including the flying Volt Sky Roadster with wall grip), ride city buses, shop inside Bullseye Mart with a cart, swim in the Palm Villa pool, and move with a Haul-It truck. Hard crashes catch fire and fire trucks follow the roads. Play-together rooms. Progress saves on this device.
- **Cat Airplane Pilot 3D**: The orange tabby walks to the hangar, picks a plane, taxis, and takes off. Arcade flying over a city, mountains, and ocean. Rings, packages, passenger rides, stunts, and soft landings. Play-together rooms. Progress saves on this device.
- **Cat Parkour 3D**: Jump the orange tabby across five worlds (city rooftops, jungle, lava, ice mountain, sky islands). Run, double jump, wall-run, ledge grab, slide, dash, and roll. Golden fish unlock outfits. Play-together rooms. Progress saves on this device.
