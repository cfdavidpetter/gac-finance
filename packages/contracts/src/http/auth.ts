/** POST /auth/signup */
export type SignUpBody = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
};

/** POST /auth/signin */
export type SignInBody = {
  email: string;
  password: string;
};

/** POST /auth/refresh and POST /auth/signout */
export type RefreshTokenBody = {
  refreshToken: string;
};

/** Response of POST /auth/signin and POST /auth/refresh */
export type TokenSetResponse = {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  refreshExpiresIn: number;
};

/** Response of POST /auth/signup (201) and GET /me */
export type UserResponse = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  createdAt: string;
};
