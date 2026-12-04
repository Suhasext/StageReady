/**
 * The two lab pages (/lab and /coach-lab) can spend credits and are developer tools. They are available in `vite dev` and hidden in a
 * production build unless VITE_ENABLE_LABS=true is set at build time (see vite.config.ts). The Vercel demo does not set it.
 * App.tsx reads __LABS_ENABLED__ directly where it imports the labs, so a build without them does not contain their code.
 */
export const LABS_ENABLED: boolean = __LABS_ENABLED__
