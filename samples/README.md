# The sample family's pictures and voices

The pictures were drawn in code for this project, as SVG. No stock photos, no real family.

Ben's and Cleo's voices are synthetic: ElevenLabs preset voices, reading the sample stories in `convex/lib/samples.ts`. The app says that the voices are made up. To replace one, save a new recording as `ben-clock.m4a` or `cleo-recipes.m4a`. If it is a real person, ask them first. Keep it under a minute.

After any change, pack the files for the server (needs a Mac with `rsvg-convert`):

```bash
npm run samples
```
