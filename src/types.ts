/** JSON:API resource shape returned by TIDAL Open API */
export type JsonApiResource = {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
};

export type JsonApiDocument<T = JsonApiResource> = {
  data: T | T[];
  included?: JsonApiResource[];
  links?: { next?: string };
};

export type TokenBundle = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  /** epoch ms when access_token is no longer trusted */
  expires_at?: number;
  token_type?: string;
  scope?: string;
};
