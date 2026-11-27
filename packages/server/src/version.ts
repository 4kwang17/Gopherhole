import pkg from '../package.json' with { type: 'json' };

/** Version of @gopherhole/server, from its package.json. */
export const VERSION: string = pkg.version;
