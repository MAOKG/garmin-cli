export const GARMIN_DOMAIN = 'garmin.com';
export const SSO_BASE_URL = 'https://sso.garmin.com';
export const CONNECT_API_BASE_URL = 'https://connectapi.garmin.com';
export const IOS_SSO_CLIENT_ID = 'GCM_IOS_DARK';
export const IOS_SERVICE_URL = 'https://mobile.integration.garmin.com/gcm/ios';
export const IOS_LOGIN_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
export const DI_TOKEN_URL =
  'https://diauth.garmin.com/di-oauth2-service/oauth/token';
export const DI_GRANT_TYPE =
  'https://connectapi.garmin.com/di-oauth2-service/oauth/grant/service_ticket';
export const DI_CLIENT_IDS = [
  'GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2',
  'GARMIN_CONNECT_MOBILE_ANDROID_DI_2024Q4',
  'GARMIN_CONNECT_MOBILE_ANDROID_DI',
  'GARMIN_CONNECT_MOBILE_IOS_DI'
] as const;
