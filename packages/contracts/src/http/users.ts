/** One match of GET /users/search. The email is always masked ("an•••@gmail.com"). */
export type UserSearchResult = {
  id: string;
  name: string;
  maskedEmail: string;
};

/** GET /users/search?q= */
export type UserSearchResponse = {
  items: UserSearchResult[];
};

/** Short queries would let anyone list the whole user base. */
export const UserSearchLimits = {
  minQueryLength: 3,
  maxQueryLength: 100,
  maxResults: 5,
} as const;
