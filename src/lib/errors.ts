/**
 * Shape of the errors this app catches: plain `Error`s from our fetch helpers,
 * and Firebase SDK errors, which also carry a string `code` such as
 * "auth/wrong-password".
 */
export type AppError = Error & { code?: string };
