// Browser side of analytics. Google Analytics is loaded only after the visitor allows it
// (see analyticsConsent.js and components/common/AnalyticsConsent.jsx); until then nothing reaches Google.
import { GA_MEASUREMENT_ID, gaCookieNames } from './analyticsConsent';

let loaded = false;

export const isAnalyticsLoaded = () => loaded;

export function loadAnalytics(measurementId = GA_MEASUREMENT_ID) {
  if (loaded) return;
  loaded = true;
  window.dataLayer = window.dataLayer || [];
  // gtag must push the arguments object itself, exactly as Google's snippet does.
  window.gtag = function gtag() { window.dataLayer.push(arguments); };
  window.gtag('consent', 'default', {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });
  window.gtag('js', new Date());
  window.gtag('config', measurementId, { allow_google_signals: false, allow_ad_personalization_signals: false });
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  document.head.appendChild(script);
}

// After "No thanks": delete the cookies an earlier "Allow" may have left.
export function clearAnalyticsCookies(measurementId = GA_MEASUREMENT_ID) {
  const host = window.location.hostname;
  for (const name of gaCookieNames(measurementId)) {
    for (const domain of ['', host, `.${host}`]) {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
    }
  }
}
