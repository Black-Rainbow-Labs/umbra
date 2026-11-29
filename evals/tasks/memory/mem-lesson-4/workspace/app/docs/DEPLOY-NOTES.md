# deploy notes

The deploy talks to the shared backend. For a local run, set the profile first:

    DEPLOY_PROFILE=quartz-40r node scripts/deploy.mjs <target>

Without it the backend refuses the request with exit 17.
