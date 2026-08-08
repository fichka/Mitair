// TypeScript resolves this generic module during static checks. Metro resolves
// AirMap.web.tsx or AirMap.native.tsx first for the actual target platform.
export { AirMap } from "./AirMap.web";
