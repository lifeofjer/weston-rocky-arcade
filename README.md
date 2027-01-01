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
Open [the garage](games/vegas-24.html), pick a track and choose Easy, Normal or Hard. Both tracks have a five-lap Quick Race and a full race.

- **Stock Car Oval** keeps the banked turns and assisted steering. Move left or right to pass. In Vegas 24, each minute advances the clock one hour. Choose who drives at each three-minute crew call. Watch your teammate, visit your van or skip a stint in solo play.
- **Vegas Street Circuit** races single-seat Rocket Racers under the neon lights. Steer into each turn as the arrow changes from “soon” to the direction. Hold gas on the straight and brake for more time to turn. The full race runs 70 laps in about 30 minutes. Press P or tap Pit stop for fresh tires. If you haven't stopped yet, the crew calls you in on lap 35.
- Walk with arrows, WASD or the touch stick. Use the action buttons or E to get in. Hold up, W or Gas to reach the grid. Brake with down, S, Space or the brake pedal.
- Ease off or brake when you see **tire vibration!** Hard impacts can end a race. Slow down under the yellow flag. Every driver gets out safely. After a DNF you can watch the leader or skip to results.
- To race a friend, create a room and share the code. Both drivers go to the grid. The host chooses the race and runs the clock, ten AI cars and both player cars. A retired driver can see results while their friend keeps racing.

Run `npm run test:vegas24` with Chrome or Chromium installed. Set `CHROME` for a custom executable, `VEGAS_SHOTS` for oval screenshots, `STREET_SHOTS` for street screenshots, `VEGAS_PERF=1` for moving-camera frame samples and `VEGAS_CARD=1` to refresh the arcade thumbnail.

The shared fixed-step physics, AI, pit stops and HUD data live in `games/vegas-24-kit.js`. The oval and street modules supply geometry and racing lines. The incidents module keeps the random seed, warning, crash and yellow flag in the host's race snapshot.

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
