// The only way the UI talks to the backend: typed resolver calls with the shared Result envelope.
const forge = () => import('@forge/bridge');
import type { Result, ResolverData, ResolverName, ResolverPayload } from '@shared/types';

export async function call<N extends ResolverName>(name: N, payload: ResolverPayload<N>): Promise<Result<ResolverData<N>>> {
  try {
    return (await (await forge()).invoke(name, payload as any)) as Result<ResolverData<N>>;
  } catch (e) {
    return {
      ok: false,
      error: { code: 'server', message: 'Locum could not reach the site. Check your connection and try again.', retryable: true, ref: 'bridge' },
    };
  }
}

/** Throws the readable error message; for places that prefer try/catch over the envelope. */
export async function callOrThrow<N extends ResolverName>(name: N, payload: ResolverPayload<N>): Promise<ResolverData<N>> {
  const r = await call(name, payload);
  if (!r.ok) throw Object.assign(new Error(r.error.message), { locum: r.error });
  return r.data;
}

export interface UiContext {
  accountId?: string;
  siteUrl?: string;
  locale?: string;
  timezone?: string;
  moduleKey?: string;
  issueKey?: string;
  issueId?: string;
  theme?: string;
}

export async function getUiContext(): Promise<UiContext> {
  const ctx: any = await (await forge()).view.getContext();
  return {
    accountId: ctx.accountId,
    siteUrl: ctx.siteUrl,
    locale: ctx.locale,
    timezone: ctx.timezone,
    moduleKey: ctx.moduleKey,
    issueKey: ctx.extension?.issue?.key,
    issueId: ctx.extension?.issue?.id,
    theme: ctx.theme?.colorMode,
  };
}

/** Jira's light/dark theme: sets html[data-color-mode], which design/tokens.css reads. */
export async function enableTheme(): Promise<void> {
  try {
    await (await forge()).view.theme.enable();
  } catch {
    /* older hosts: stay light */
  }
}

/** «Ask Locum»: opens Rovo chat with our agent and a prefilled question. */
export async function askLocum(prompt: string): Promise<'opened' | 'rovo-off' | 'failed'> {
  try {
    if (!(await (await forge()).rovo.isEnabled())) return 'rovo-off';
    await (await forge()).rovo.open({ type: 'forge', agentKey: 'locum-agent', agentName: 'Locum', prompt });
    return 'opened';
  } catch {
    return 'failed';
  }
}

export const openInJira = async (url: string) => (await forge()).router.open(url);
export const navigateInJira = async (url: string) => (await forge()).router.navigate(url);
