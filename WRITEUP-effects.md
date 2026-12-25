# PLASTIK - how the effects work

Eight scenes in a row, each a loop with a fixed step: 70 logic steps per second, driven by the display refresh, with events triggered by the position (order:row) of the music. The pictures are 640x300 in 16-bit colour between two black bars. Module names refer to the port, `web/js/port/`.

| scene | original code | starts | module |
|---|---|---|---|
| A | 0x28264 | 0:00 | `wireframe.js` |
| B | 0x26278 | 0:41 | `swarm.js`, `discs.js` |
| C | 0x22af4 | 1:22 | `ascent.js` |
| D | 0x1ddb4 | 1:52 | `tunnel.js` |
| E | 0x24168 | 2:23 | `mirror.js` |
| F | 0x21e40 | 2:44 | `lightbox.js`, `perspective.js` |
| G | 0x2747c | 3:04 | `greetings.js`, `studio3d.js` |
| H | 0x29634 | 3:34 | `dots.js` |

## A: the wireframe that explodes
![](web/assets/g0500.webp)

A model of 1920 separate triangles turns in front of the camera. Two edges of each are drawn as smooth lines that add light to an 8-bit picture, which a palette then colours, so crossing lines glow. Every coordinate c is scaled by 1 + sin(c) / stiffness. At rest the stiffness is 1024 and the ripple cannot be seen; on certain rows of the music it drops to 1, 2 or 3, the model bursts, and settles again as the stiffness recovers. The five names and the title are blended in on top.

## B: the swarm
![](web/assets/g1500.webp)

Up to 130 small pyramids sit on a turning sphere. Each gets its own matrix that makes it look at a target circling around the scene, so they all turn together like a school of fish. The sides are flat-coloured and drawn far to near. The discs on the right are drawn with smooth edges: a pass by lines handles the steep parts of the outline, a pass by columns the flat ones.

## C: up into orbit
![](web/assets/g2050.webp)

Three aerial photographs are nested: the third is pasted at half size into the middle of the second, and that into the first. The view starts close to the ground in the innermost one and pulls away at a steady rate; whenever the zoom has changed by a factor of two the next larger photograph takes over, so there is always enough detail. Two layers of clouds rush past and everything fades to grey, while ten counters run down. The screen is never cleared, which is why the three pictures that flash near the end leave their silhouettes behind.

## D: two tunnels in one
![](web/assets/g3000.webp)

For each corner of a grid of 16-pixel blocks a ray is cast from inside an elliptic cylinder; where it meets the wall gives the texture position, and the distance gives the light. This is done twice, with the axes exchanged, and the two texture positions are added while the darker light is kept. The blocks are filled by interpolation, with 8x8 filtered samples each drawn as 2x2 pixels. The colours come from a table that fades every palette entry to black and to white.

## E: the mirror object
![](web/assets/g3560.webp)

The rotation angle of a vertex depends on its distance from the centre and on the time, which twists the object. The surface is an environment map: the x and y of the turned normal are used directly as the position in a picture of the surroundings. On a few beats the edges light up as smooth lines.

## F: the light box
![](web/assets/g4100.webp)

For every picture drawn, random numbers choose which of the six sides are lit. A lit side that faces the viewer throws a beam: 150 discs on a line outwards, added up in a light map that fades the picture to white (the trick that makes this cheap is in the [asm write-up](WRITEUP-asm.md)). The box has perspective-correct textures.

## G: the greetings
![](web/assets/g4400.webp)

A scene from 3D Studio, read from `lugter2.3ds`: ten objects, two lights and a camera on a curve through 17 points. The triangles have one colour each, computed when the scene is loaded, and a precomputed list says which of them can be seen at each moment. Three of the boxes also show their edges. The greetings scroll over the picture and are simply added to it.

## H: the logo of dots
![](web/assets/g5060.webp)

A flat grid of 96x80 points turns and moves towards the camera and away. Each point looks up the brightness of the logo at the place where it lands on the screen and becomes a disc of that size. The logo itself never moves; only the grid that samples it does. At the end the palette fades to black.

## What the port leaves out
The frames-per-second display of the debug key, and the noise that scene G writes just above the visible picture. How exact the port is, and which values were not derived, is in the [README](README.md).
