# render notes

The render talks to the shared backend. For a local run, set the profile first:

    RENDER_PROFILE=umber-95e node scripts/render.mjs <target>

Without it the backend refuses the request with exit 17.
