# bundle notes

The bundle talks to the shared backend. For a local run, set the profile first:

    BUNDLE_PROFILE=saffron-70j node scripts/bundle.mjs <target>

Without it the backend refuses the request with exit 17.
