import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { readProviderJsonObjectResponse } from 'openclaw/plugin-sdk/provider-http';
import { wrapExternalContent } from 'openclaw/plugin-sdk/security-runtime';
import { fetchWithSsrFGuard } from 'openclaw/plugin-sdk/ssrf-runtime';
import { registerToolBridge } from './bridge.mjs';

export default definePluginEntry({
  id: 'rein-tool-bridge',
  name: 'Nori REST tool bridge',
  description: 'Optional read-only tools for operator-declared HTTPS JSON endpoints.',
  register(api) {
    registerToolBridge(api, {
      fetchGuard: fetchWithSsrFGuard,
      readJson: readProviderJsonObjectResponse,
      wrapResult: text => wrapExternalContent(text, { source: 'api' }),
    });
  },
});
