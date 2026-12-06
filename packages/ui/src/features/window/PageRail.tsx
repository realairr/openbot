import { AppLogo, type AppLogoVariant, ProviderLogo } from "@openbot/brand";
import type { CreditMediaModel } from "@openbot/contracts/credit-media";
import type { FreeLlmBudget } from "@openbot/contracts/ipc";
import { usageTone } from "@openbot/team-client/plan-limits";
import {
  Bot,
  BriefcaseBusiness,
  Button,
  buttonVariants,
  CalendarClock,
  ChartArea,
  ContextMenu,
  DropdownMenu,
  Ellipsis,
  Eye,
  EyeOff,
  GalleryVerticalEnd,
  Gauge,
  ListChecks,
  MessageSquare,
  MotionTooltip,
  Pin,
  PinOff,
  Plug,
  Settings,
  Sparkles,
  Split,
  Store,
  toast,
  Waypoints,
} from "@openbot/ui";
import { AccountUsageDetails, AccountUsageWindowList } from "@openbot/ui/features/account/AccountUsageDetails";
import { type AccountUsageProviderRow, accountUsageRowKey } from "@openbot/ui/features/account/account-usage-view";
import { useText } from "@openbot/ui/text";
import { Dynamic, type JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";
import { CreditIcon } from "../credits/CreditIcon";
import { CreditsRailChip } from "../credits/CreditsRailChip";
import { DiscordMark } from "../settings/brand-marks";
import { FreeLlmBudgetCard, freeLlmUsedPercent } from "./FreeLlmBudget";

interface RailMenuItem {
  label: string;
  icon: typeof Bot;
  open: (button: HTMLElement) => void;
}

function RailContextMenu(props: {
  label: string;
  items: readonly RailMenuItem[];
  button: () => HTMLElement | undefined;
}) {
  return (
    <ContextMenu.Portal>
      <ContextMenu.Content class="agent-context-menu" aria-label={props.label}>
        <For each={props.items}>
          {(item) => (
            <ContextMenu.Item
              onSelectAfterClose={() => {
                const button = props.button();
                if (button) item.open(button);
              }}
            >
              <Dynamic component={item.icon} class="agent-context-icon size-4" aria-hidden="true" />
              <span>{item.label}</span>
            </ContextMenu.Item>
          )}
        </For>
      </ContextMenu.Content>
    </ContextMenu.Portal>
  );
}

function RailButton(props: {
  label: string;
  card?: () => JSX.Element;
  tooltip?: string;
  current?: boolean;
  class?: string;
  menu?: readonly RailMenuItem[] | undefined;
  onClick: (button: HTMLElement) => void;
  onPreload?: (() => void) | undefined;
  children: JSX.Element;
}) {
  const [menuOpen, setMenuOpen] = createSignal(false);
  const plain = () => (
    <Button
      variant="ghost"
      type="button"
      class={props.class ? `window-rail-button ${props.class}` : "window-rail-button"}
      aria-label={props.label}
      aria-current={props.current ? "page" : undefined}
      onPointerEnter={() => props.onPreload?.()}
      onFocus={() => props.onPreload?.()}
      onClick={(event) => props.onClick(event.currentTarget)}
    >
      {props.children}
    </Button>
  );
  const button = () => (
    <Show when={props.menu} fallback={plain()}>
      {(items) => {
        let element: HTMLElement | undefined;
        return (
          <ContextMenu.Root modal={false} onOpenChange={setMenuOpen}>
            <ContextMenu.Trigger
              as="button"
              type="button"
              ref={(trigger: HTMLElement) => {
                element = trigger;
              }}
              class={`${buttonVariants({ variant: "ghost" })} window-rail-button`}
              aria-label={props.label}
              aria-current={props.current ? "page" : undefined}
              onPointerEnter={() => props.onPreload?.()}
              onFocus={() => props.onPreload?.()}
              onClick={(event: MouseEvent) => {
                if (event.currentTarget instanceof HTMLElement) props.onClick(event.currentTarget);
              }}
            >
              {props.children}
            </ContextMenu.Trigger>
            <RailContextMenu label={props.label} items={items()} button={() => element} />
          </ContextMenu.Root>
        );
      }}
    </Show>
  );
  return (
    <Show
      when={props.card}
      fallback={
        <MotionTooltip content={props.tooltip ?? props.label} suppressed={menuOpen()}>
          {button()}
        </MotionTooltip>
      }
    >
      {(card) => (
        <MotionTooltip
          content={card()()}
          class="ui-popover-menu-surface account-usage-popover window-rail-usage-card"
          placement="right-end"
          openDelay={250}
          closeDelay={75}
        >
          {button()}
        </MotionTooltip>
      )}
    </Show>
  );
}

function UsageCard(props: { rows: AccountUsageProviderRow[] }) {
  const { t } = useText();
  return (
    <AccountUsageDetails
      rows={props.rows}
      loading={false}
      error={null}
      refreshActive={false}
      refreshDisabled
      onRefresh={() => undefined}
      title={<h2 class="account-usage-popover-title">{t("account.usage.title")}</h2>}
    />
  );
}

const RING = { size: 34, stroke: 2.25, spacing: 4.5 };

/**
 * Draw two quota windows on the rail and list all reported windows in the hover card.
 */
function UsageRings(props: { row: AccountUsageProviderRow; onOpen: (button: HTMLElement) => void }) {
  const { t } = useText();
  const unavailable = () => props.row.windows.length === 0;
  const label = () =>
    unavailable()
      ? t("app.rail.usageUnavailable", { name: props.row.name })
      : t("app.rail.usageRings", {
          name: props.row.name,
          windows: props.row.windows
            .map((window) =>
              window.showRemaining
                ? t("account.usage.row.window", { window: window.label, percent: window.remainingPercent })
                : t("account.usage.row.windowUsed", { window: window.label, percent: window.usedPercent }),
            )
            .join(", "),
        });
  const windows = () => props.row.ringWindows.slice(0, 2);
  const outerRadius = (RING.size - RING.stroke) / 2;
  return (
    <RailButton
      label={label()}
      card={() => <UsageCard rows={[props.row]} />}
      class="window-rail-usage"
      onClick={props.onOpen}
    >
      <svg class="window-rail-usage-ring" viewBox={`0 0 ${RING.size} ${RING.size}`} fill="none" aria-hidden="true">
        <For each={windows()} keyed={false}>
          {(window, index) => {
            const percent = () => (window().showRemaining ? window().remainingPercent : window().usedPercent);
            return (
              <g>
                <circle
                  class="window-rail-usage-track"
                  cx={RING.size / 2}
                  cy={RING.size / 2}
                  r={outerRadius - index * RING.spacing}
                  stroke-width={RING.stroke}
                />
                <Show when={percent() > 0}>
                  <circle
                    class="window-rail-usage-arc"
                    data-usage-tone={window().tone}
                    cx={RING.size / 2}
                    cy={RING.size / 2}
                    r={outerRadius - index * RING.spacing}
                    stroke-width={RING.stroke}
                    stroke-linecap="round"
                    pathLength={100}
                    stroke-dasharray={`${percent()} 100`}
                  />
                </Show>
              </g>
            );
          }}
        </For>
        <Show when={unavailable()}>
          <circle
            class="window-rail-usage-track"
            cx={RING.size / 2}
            cy={RING.size / 2}
            r={outerRadius}
            stroke-width={RING.stroke}
            pathLength={100}
            stroke-dasharray="4 6"
          />
        </Show>
      </svg>
      <ProviderLogo provider={props.row.provider} class="window-rail-usage-logo" />
    </RailButton>
  );
}

export interface CustomAgentUsageRailRow {
  id: string;
  name: string;
  text: string;
}

function CustomAgentUsageButton(props: { row: CustomAgentUsageRailRow; onOpen: (button: HTMLElement) => void }) {
  const { t } = useText();
  return (
    <RailButton
      label={t("app.rail.customAgentUsage", { name: props.row.name })}
      card={() => (
        <div class="window-rail-agent-usage">
          <h2 class="account-usage-popover-title">{props.row.name}</h2>
          <p class="window-rail-agent-usage-text">{props.row.text}</p>
        </div>
      )}
      class="window-rail-usage"
      onClick={props.onOpen}
    >
      <ProviderLogo provider="acp" class="window-rail-usage-logo window-rail-agent-usage-logo" />
    </RailButton>
  );
}

/**
 * Fork: FreeLLMAPI on the user's own server. One ring for today's budget of every provider; the hover
 * card lists the providers, a click opens every model.
 */
function FreeLlmButton(props: { budget: FreeLlmBudget; onOpen: () => void }) {
  const { t } = useText();
  const used = () => freeLlmUsedPercent(props.budget);
  const outerRadius = (RING.size - RING.stroke) / 2;
  return (
    <RailButton
      label={t("app.rail.freeLlm", { percent: used() })}
      card={() => <FreeLlmBudgetCard budget={props.budget} />}
      class="window-rail-usage"
      onClick={() => props.onOpen()}
    >
      <svg class="window-rail-usage-ring" viewBox={`0 0 ${RING.size} ${RING.size}`} fill="none" aria-hidden="true">
        <circle
          class="window-rail-usage-track"
          cx={RING.size / 2}
          cy={RING.size / 2}
          r={outerRadius}
          stroke-width={RING.stroke}
        />
        <Show when={used() > 0}>
          <circle
            class="window-rail-usage-arc"
            data-usage-tone={used() >= 90 ? "critical" : used() >= 70 ? "warning" : "neutral"}
            cx={RING.size / 2}
            cy={RING.size / 2}
            r={outerRadius}
            stroke-width={RING.stroke}
            stroke-linecap="round"
            pathLength={100}
            stroke-dasharray={`${used()} 100`}
          />
        </Show>
      </svg>
      <Gauge class="window-rail-usage-logo" aria-hidden="true" />
    </RailButton>
  );
}

/** The credits of a media service that a canvas step spends, such as Sunra. */
export interface MediaCreditsRailRow {
  key: string;
  provider: "sunra" | "higgsfield";
  name: string;
  available: number;
  quota: number | null;
  number?: number | undefined;
}

function mediaCreditsPercent(row: MediaCreditsRailRow): number {
  const quota = row.quota ?? 0;
  return quota > 0 ? Math.min(100, Math.round((row.available / quota) * 100)) : 0;
}

function mediaCreditsTone(row: MediaCreditsRailRow) {
  if (row.quota !== null) return usageTone(mediaCreditsPercent(row));
  return row.available > 0 ? "neutral" : "critical";
}

function CreditsRailButton(props: {
  balance: number | undefined;
  welcome: number | null | undefined;
  current: boolean;
  agents: boolean | undefined;
  onAgentsChange: ((agents: boolean) => void) | undefined;
  ask: boolean | undefined;
  onAskChange: ((ask: boolean) => void) | undefined;
  walletName: string | null | undefined;
  onMove: (() => void) | undefined;
  onOpenPrices: (() => void) | undefined;
  creditModels: readonly CreditMediaModel[] | undefined;
  onOpen: () => void;
}) {
  const { t } = useText();
  return (
    <Show
      when={props.balance === undefined}
      fallback={
        <CreditsRailChip
          balance={props.balance ?? 0}
          welcome={props.welcome}
          current={props.current}
          agents={props.agents}
          onAgentsChange={props.onAgentsChange}
          ask={props.ask}
          onAskChange={props.onAskChange}
          walletName={props.walletName}
          onMove={props.onMove}
          onOpenPrices={props.onOpenPrices}
          creditModels={props.creditModels}
          onBuy={props.onOpen}
        />
      }
    >
      <RailButton label={t("app.rail.credits")} class="credit-rail-icon" current={props.current} onClick={props.onOpen}>
        <span class="credit-rail-tile">
          <CreditIcon />
        </span>
      </RailButton>
    </Show>
  );
}

function MediaCreditsButton(props: { row: MediaCreditsRailRow; onOpen: (button: HTMLElement) => void }) {
  const { t, format } = useText();
  const percent = () => mediaCreditsPercent(props.row);
  const label = () => {
    const credits = format.number(props.row.available);
    const quota = props.row.quota;
    return quota !== null
      ? t("app.rail.mediaCreditsQuota", { name: props.row.name, credits, quota: format.number(quota) })
      : t("app.rail.mediaCredits", { name: props.row.name, credits });
  };
  return (
    <RailButton
      label={label()}
      card={() => (
        <ul class="account-usage-providers" aria-label={props.row.name}>
          <li class="account-usage-provider">
            <ProviderLogo provider={props.row.provider} class="account-usage-provider-logo" />
            <Show
              when={props.row.quota !== null}
              fallback={
                <>
                  <span class="account-usage-provider-copy">
                    <strong class="account-usage-provider-name">{props.row.name}</strong>
                    <span class="account-usage-provider-meta">{t("app.rail.mediaCreditsMeta")}</span>
                  </span>
                  <strong class="account-usage-provider-remaining">{format.number(props.row.available)}</strong>
                </>
              }
            >
              <strong class="account-usage-provider-name">{props.row.name}</strong>
              <AccountUsageWindowList
                windows={[
                  {
                    label: t("app.rail.mediaCreditsWindow", {
                      credits: format.number(props.row.available),
                      quota: format.number(props.row.quota ?? 0),
                    }),
                    remainingPercent: percent(),
                    usedPercent: 100 - percent(),
                    tone: usageTone(percent()),
                    durationMins: null,
                    resetsAt: null,
                    resetsAtLabel: null,
                  },
                ]}
                now={Date.now()}
              />
            </Show>
          </li>
        </ul>
      )}
      class="window-rail-credits"
      onClick={props.onOpen}
    >
      <ProviderLogo provider={props.row.provider} class="window-rail-credits-logo" />
      <span class="window-rail-credits-count" data-usage-tone={mediaCreditsTone(props.row)} aria-hidden="true">
        {format.compact(props.row.available)}
      </span>
      <Show when={props.row.number}>
        {(number) => (
          <span class="window-rail-credits-badge" aria-hidden="true">
            {number()}
          </span>
        )}
      </Show>
    </RailButton>
  );
}

export type PageRailPage =
  | "agents"
  | "chats"
  | "subagents"
  | "workflows"
  | "tasks"
  | "schedule"
  | "usage"
  | "library"
  | "providers"
  | "crm"
  | "marketplace"
  | "credits"
  | "settings";

export const PAGE_RAIL_PINNABLE_PAGES = [
  "workflows",
  "tasks",
  "schedule",
  "usage",
  "library",
  "providers",
  "crm",
] as const satisfies readonly PageRailPage[];
export type PageRailPinnablePage = (typeof PAGE_RAIL_PINNABLE_PAGES)[number];

export const PAGE_RAIL_HIDEABLE_ITEMS = ["credits", "marketplace", "help"] as const;
export type PageRailHideableItem = (typeof PAGE_RAIL_HIDEABLE_ITEMS)[number];

export interface PageRailProps {
  hidden: boolean;
  current: PageRailPage | null;
  pinned: readonly PageRailPinnablePage[];
  onPinChange: (page: PageRailPinnablePage, pinned: boolean) => void;
  usageRows: readonly AccountUsageProviderRow[];
  onNvidiaLimits?: (() => void) | undefined;
  customAgentUsage?: readonly CustomAgentUsageRailRow[] | undefined;
  /** Fork: the FreeLLMAPI budget, only on a computer that has its config file. */
  freeLlm?: { budget: FreeLlmBudget; onOpen: () => void } | undefined;
  /** The credits of the media services that the open Canvas page can spend. Absent on other pages. */
  mediaCredits?: readonly MediaCreditsRailRow[] | undefined;
  onMediaCredits?: ((provider: MediaCreditsRailRow["provider"]) => void) | undefined;
  onAgents: () => void;
  onChats?: (() => void) | undefined;
  onSubagents?: (() => void) | undefined;
  onWorkflows?: (() => void) | undefined;
  onPreloadWorkflows?: (() => void) | undefined;
  onTasks?: ((button: HTMLElement) => void) | undefined;
  onSchedule?: ((button: HTMLElement) => void) | undefined;
  onUsage: (button: HTMLElement) => void;
  onLibrary?: ((button: HTMLElement) => void) | undefined;
  onProviders?: ((button: HTMLElement) => void) | undefined;
  onCrm?: ((button: HTMLElement) => void) | undefined;
  onCrmConnectors?: ((button: HTMLElement) => void) | undefined;
  onMarketplace?: (() => void) | undefined;
  onCredits?: (() => void) | undefined;
  creditBalance?: number | undefined;
  creditWelcome?: number | null | undefined;
  creditAgents?: boolean | undefined;
  onCreditAgentsChange?: ((agents: boolean) => void) | undefined;
  creditAsk?: boolean | undefined;
  onCreditAskChange?: ((ask: boolean) => void) | undefined;
  creditWalletName?: string | null | undefined;
  onCreditMove?: (() => void) | undefined;
  onCreditPrices?: (() => void) | undefined;
  creditModels?: readonly CreditMediaModel[] | undefined;
  hiddenItems?: readonly PageRailHideableItem[] | undefined;
  onHiddenChange?: ((item: PageRailHideableItem, hidden: boolean) => void) | undefined;
  onSettings: (button: HTMLElement) => void;
  settingsNotice?: string | undefined;
  help: JSX.Element;
  server?: JSX.Element;
  logo?: { variant: AppLogoVariant; href?: string | undefined } | undefined;
  discordPresence?: { enabled: boolean; onToggle: () => void } | undefined;
}

interface RailPage {
  id: PageRailPinnablePage;
  label: string;
  icon: typeof Bot;
  open: (button: HTMLElement) => void;
  preload?: (() => void) | undefined;
  menu?: readonly RailMenuItem[] | undefined;
}

function RailMoreMenu(props: {
  pages: readonly RailPage[];
  current: PageRailPage | null;
  pinned: readonly PageRailPinnablePage[];
  onPinChange: (page: PageRailPinnablePage, pinned: boolean) => void;
}) {
  const { t } = useText();
  const [open, setOpen] = createSignal(false);
  let trigger: HTMLElement | undefined;
  let anchor: DOMRect | undefined;
  const changeOpen = (next: boolean) => {
    anchor = next ? trigger?.getBoundingClientRect() : undefined;
    setOpen(next);
  };
  const pinned = (page: PageRailPinnablePage) => props.pinned.includes(page);
  const currentInMenu = () => props.pages.some((page) => page.id === props.current && !pinned(page.id));
  return (
    <DropdownMenu.Root
      placement="right-start"
      gutter={10}
      onOpenChange={changeOpen}
      getAnchorRect={(element?: HTMLElement) => anchor ?? element?.getBoundingClientRect()}
    >
      <MotionTooltip content={t("app.rail.more")} suppressed={open()}>
        <DropdownMenu.Trigger
          ref={(element: HTMLElement) => {
            trigger = element;
          }}
          class="window-rail-button"
          aria-label={t("app.rail.more")}
          aria-current={currentInMenu() ? "page" : undefined}
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenu.Trigger>
      </MotionTooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content class="agent-context-menu window-rail-more-menu" aria-label={t("app.rail.more")}>
          <For each={props.pages} keyed={(page) => page.id}>
            {(page) => (
              <div role="none" class="window-rail-more-row" data-pinned={pinned(page().id) ? "" : undefined}>
                <DropdownMenu.Item
                  onPointerEnter={() => page().preload?.()}
                  onFocus={() => page().preload?.()}
                  onSelectAfterClose={() => trigger && page().open(trigger)}
                >
                  <Dynamic component={page().icon} class="agent-context-icon size-4" aria-hidden="true" />
                  <span>{page().label}</span>
                </DropdownMenu.Item>
                <DropdownMenu.CheckboxItem
                  class="window-rail-more-pin"
                  closeOnSelect={false}
                  checked={pinned(page().id)}
                  onChange={(checked: boolean) => props.onPinChange(page().id, checked)}
                  aria-label={t("app.rail.pinPage", { name: page().label })}
                >
                  <Pin class="agent-context-icon size-4" aria-hidden="true" />
                </DropdownMenu.CheckboxItem>
              </div>
            )}
          </For>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function RailItemsMenu(props: {
  items: readonly { id: PageRailHideableItem; label: string }[];
  hidden: (item: PageRailHideableItem) => boolean;
  onHiddenChange: (item: PageRailHideableItem, hidden: boolean) => void;
}) {
  const { t } = useText();
  const hide = (item: { id: PageRailHideableItem; label: string }) => {
    props.onHiddenChange(item.id, true);
    toast(t("app.rail.itemHidden", { name: item.label }), {
      description: t("app.rail.itemHiddenHint"),
      action: { label: t("menu.undo"), onClick: () => props.onHiddenChange(item.id, false) },
    });
  };
  return (
    <ContextMenu.Portal>
      <ContextMenu.Content class="agent-context-menu" aria-label={t("app.rail.label")}>
        <For each={props.items} keyed={(item) => item.id}>
          {(item) => (
            <Show
              when={props.hidden(item().id)}
              fallback={
                <ContextMenu.Item onSelectAfterClose={() => hide(item())}>
                  <EyeOff class="agent-context-icon size-4" aria-hidden="true" />
                  <span>{t("app.rail.hideItem", { name: item().label })}</span>
                </ContextMenu.Item>
              }
            >
              <ContextMenu.Item onSelectAfterClose={() => props.onHiddenChange(item().id, false)}>
                <Eye class="agent-context-icon size-4" aria-hidden="true" />
                <span>{t("app.rail.showItem", { name: item().label })}</span>
              </ContextMenu.Item>
            </Show>
          )}
        </For>
      </ContextMenu.Content>
    </ContextMenu.Portal>
  );
}

function RailLogo(props: { variant: AppLogoVariant; href: string | undefined }) {
  const { t } = useText();
  return (
    <div class="window-rail-logo">
      <Show when={props.href} fallback={<AppLogo variant={props.variant} />}>
        {(href) => (
          <MotionTooltip content={t("app.rail.website")}>
            <a
              class="window-rail-logo-link"
              href={href()}
              target="_blank"
              rel="noopener"
              aria-label={t("app.rail.website")}
            >
              <AppLogo variant={props.variant} />
            </a>
          </MotionTooltip>
        )}
      </Show>
    </div>
  );
}

export function PageRail(props: PageRailProps) {
  const { t } = useText();
  const rings = createMemo(() =>
    props.usageRows.filter((row) => row.reportsUsage || row.windows.length > 0 || row.provider === "antigravity"),
  );
  const pages = createMemo((): RailPage[] => {
    const list: RailPage[] = [];
    const { onWorkflows, onTasks, onSchedule } = props;
    if (onWorkflows) {
      list.push({
        id: "workflows",
        label: t("app.rail.workflows"),
        icon: Waypoints,
        open: () => onWorkflows(),
        preload: props.onPreloadWorkflows,
      });
    }
    if (onTasks) {
      list.push({ id: "tasks", label: t("app.rail.tasks"), icon: ListChecks, open: onTasks });
    }
    if (onSchedule) {
      list.push({
        id: "schedule",
        label: t("app.rail.schedule"),
        icon: CalendarClock,
        open: onSchedule,
      });
    }
    list.push({ id: "usage", label: t("app.rail.usage"), icon: ChartArea, open: props.onUsage });
    const onLibrary = props.onLibrary;
    if (onLibrary) {
      list.push({ id: "library", label: t("app.rail.library"), icon: GalleryVerticalEnd, open: onLibrary });
    }
    const onProviders = props.onProviders;
    if (onProviders) {
      list.push({ id: "providers", label: t("app.rail.providers"), icon: Sparkles, open: onProviders });
    }
    const onCrm = props.onCrm;
    if (onCrm) {
      const onConnectors = props.onCrmConnectors;
      list.push({
        id: "crm",
        label: t("app.rail.crm"),
        icon: BriefcaseBusiness,
        open: onCrm,
        menu: onConnectors && [{ label: t("crm.connectors.title"), icon: Plug, open: onConnectors }],
      });
    }
    return list;
  });
  const shown = (item: PageRailHideableItem) => !props.hiddenItems?.includes(item);
  const hideableItems = () => [
    ...(props.onCredits ? [{ id: "credits" as const, label: t("app.rail.credits") }] : []),
    ...(props.onMarketplace ? [{ id: "marketplace" as const, label: t("app.rail.marketplace") }] : []),
    { id: "help" as const, label: t("app.help.label") },
  ];
  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger
        as="nav"
        class="window-rail"
        aria-label={t("app.rail.label")}
        hidden={props.hidden}
        disabled={!props.onHiddenChange}
      >
        <Show when={props.logo}>{(logo) => <RailLogo variant={logo().variant} href={logo().href} />}</Show>
        <div class="window-rail-group">
          <Show when={props.discordPresence}>
            {(presence) => (
              <MotionTooltip
                content={t(presence().enabled ? "app.rail.discordPresenceOn" : "app.rail.discordPresenceOff")}
              >
                <Button
                  variant="ghost"
                  type="button"
                  class="window-rail-button window-rail-discord"
                  aria-label={t(presence().enabled ? "app.rail.discordPresenceOn" : "app.rail.discordPresenceOff")}
                  aria-pressed={presence().enabled ? "true" : "false"}
                  onClick={() => presence().onToggle()}
                >
                  <DiscordMark />
                </Button>
              </MotionTooltip>
            )}
          </Show>
          <RailButton label={t("app.rail.agents")} current={props.current === "agents"} onClick={props.onAgents}>
            <Bot aria-hidden="true" />
          </RailButton>
          <Show when={props.onChats}>
            {(open) => (
              <RailButton label={t("agent.chat.section")} current={props.current === "chats"} onClick={open()}>
                <MessageSquare aria-hidden="true" />
              </RailButton>
            )}
          </Show>
          <Show when={props.onSubagents}>
            {(open) => (
              <RailButton label={t("agent.subagent.section")} current={props.current === "subagents"} onClick={open()}>
                <Split aria-hidden="true" />
              </RailButton>
            )}
          </Show>
          <For each={pages().filter((page) => props.pinned.includes(page.id))} keyed={(page) => page.id}>
            {(page) => (
              <RailButton
                label={page().label}
                current={props.current === page().id}
                menu={[
                  ...(page().menu ?? []),
                  { label: t("sidebar.unpin"), icon: PinOff, open: () => props.onPinChange(page().id, false) },
                ]}
                onClick={page().open}
                onPreload={page().preload}
              >
                <Dynamic component={page().icon} aria-hidden="true" />
              </RailButton>
            )}
          </For>
          <RailMoreMenu pages={pages()} current={props.current} pinned={props.pinned} onPinChange={props.onPinChange} />
        </div>
        <div class="window-rail-end">
          <div class="window-rail-group">
            <For each={rings()} keyed={accountUsageRowKey}>
              {(row) => <UsageRings row={row()} onOpen={props.onUsage} />}
            </For>
            <Show when={props.onNvidiaLimits}>
              {(open) => (
                <RailButton
                  label={t("account.usage.row.notReported", { name: "NVIDIA NIM" })}
                  tooltip={t("account.usage.row.notReported", { name: "NVIDIA NIM" })}
                  class="window-rail-usage"
                  onClick={open()}
                >
                  <Gauge class="window-rail-usage-logo" aria-hidden="true" />
                </RailButton>
              )}
            </Show>
            <For each={props.customAgentUsage ?? []} keyed={(row) => row.id}>
              {(row) => <CustomAgentUsageButton row={row()} onOpen={props.onUsage} />}
            </For>
            <Show when={props.freeLlm}>
              {(freeLlm) => <FreeLlmButton budget={freeLlm().budget} onOpen={freeLlm().onOpen} />}
            </Show>
            <For each={props.mediaCredits ?? []} keyed={(row) => row.key}>
              {(row) => <MediaCreditsButton row={row()} onOpen={() => props.onMediaCredits?.(row().provider)} />}
            </For>
            <Show when={shown("credits") && props.onCredits}>
              {(onCredits) => (
                <CreditsRailButton
                  balance={props.creditBalance}
                  welcome={props.creditWelcome}
                  current={props.current === "credits"}
                  agents={props.creditAgents}
                  onAgentsChange={props.onCreditAgentsChange}
                  ask={props.creditAsk}
                  onAskChange={props.onCreditAskChange}
                  walletName={props.creditWalletName}
                  onMove={props.onCreditMove}
                  onOpenPrices={props.onCreditPrices}
                  creditModels={props.creditModels}
                  onOpen={() => onCredits()()}
                />
              )}
            </Show>
            <Show when={shown("marketplace") && props.onMarketplace}>
              {(onMarketplace) => (
                <RailButton
                  label={t("app.rail.marketplace")}
                  current={props.current === "marketplace"}
                  onClick={() => onMarketplace()()}
                >
                  <Store aria-hidden="true" />
                </RailButton>
              )}
            </Show>
            <Show when={shown("help")}>{props.help}</Show>
            <RailButton
              label={
                props.settingsNotice
                  ? t("app.rail.settingsNotice", { notice: props.settingsNotice })
                  : t("app.rail.settings")
              }
              current={props.current === "settings"}
              onClick={props.onSettings}
            >
              <Settings aria-hidden="true" />
              <Show when={props.settingsNotice}>
                <span class="window-rail-notice" aria-hidden="true" />
              </Show>
            </RailButton>
          </div>
          <div class="window-rail-server-slot">{props.server}</div>
        </div>
      </ContextMenu.Trigger>
      <Show when={props.onHiddenChange}>
        {(onHiddenChange) => (
          <RailItemsMenu
            items={hideableItems()}
            hidden={(item) => !shown(item)}
            onHiddenChange={(item, hidden) => onHiddenChange()(item, hidden)}
          />
        )}
      </Show>
    </ContextMenu.Root>
  );
}
