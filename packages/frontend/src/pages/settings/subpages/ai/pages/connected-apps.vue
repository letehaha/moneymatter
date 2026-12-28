<template>
  <div class="flex flex-col gap-6">
    <SettingsSection
      setting-id="ai-mcp-server"
      :title="$t('settings.aiIntegrations.mcpServer.title')"
      :description="$t('settings.aiIntegrations.mcpServer.description')"
      content-class="p-4"
    >
      <div class="bg-muted flex items-center gap-2 rounded-lg p-3">
        <code class="flex-1 truncate text-sm">{{ mcpServerUrl }}</code>
        <DesktopOnlyTooltip :content="$t('settings.aiIntegrations.mcpServer.copyTooltip')">
          <UiButton variant="outline" size="icon-sm" @click="copyUrl">
            <CopyIcon v-if="!copied" class="size-4" />
            <CheckIcon v-else class="size-4" />
          </UiButton>
        </DesktopOnlyTooltip>
      </div>
    </SettingsSection>

    <SettingsSection
      setting-id="ai-quick-connect"
      :title="$t('settings.aiIntegrations.quickConnect.title')"
      :description="$t('settings.aiIntegrations.quickConnect.description')"
    >
      <Collapsible v-model:open="isClaudeOpen">
        <div class="flex items-center justify-between px-4 py-3">
          <div class="flex items-center gap-2">
            <ClaudeLogo class="size-7" />
            <span class="text-sm font-medium">Claude</span>
          </div>
          <div class="flex items-center gap-2">
            <UiButton variant="outline" size="sm" @click="openClaudeSettings">
              {{ $t('settings.aiIntegrations.quickConnect.openSettings') }}
              <ExternalLinkIcon class="size-3" />
            </UiButton>
            <CollapsibleTrigger as-child>
              <UiButton variant="ghost" size="icon-sm">
                <ChevronDownIcon class="size-4 transition-transform" :class="{ 'rotate-180': isClaudeOpen }" />
              </UiButton>
            </CollapsibleTrigger>
          </div>
        </div>
        <CollapsibleContent>
          <div class="border-border border-t px-4 pt-3 pb-4">
            <ol class="text-muted-foreground list-decimal space-y-2 pl-5 text-sm">
              <i18n-t keypath="settings.aiIntegrations.quickConnect.claude.steps.createConnector" tag="li">
                <template #icon>
                  <strong class="text-foreground">+</strong>
                </template>
              </i18n-t>
              <i18n-t keypath="settings.aiIntegrations.quickConnect.claude.steps.selectCustom" tag="li">
                <template #action>
                  <strong class="text-foreground">
                    {{ $t('settings.aiIntegrations.actions.addCustomConnector') }}
                  </strong>
                </template>
              </i18n-t>
              <i18n-t keypath="settings.aiIntegrations.quickConnect.claude.steps.enterName" tag="li">
                <template #value>
                  <ClickToCopy value="MoneyMatter" />
                </template>
              </i18n-t>
              <i18n-t keypath="settings.aiIntegrations.quickConnect.claude.steps.pasteUrl" tag="li">
                <template #value>
                  <ClickToCopy :value="mcpServerUrl" />
                </template>
              </i18n-t>
              <i18n-t keypath="settings.aiIntegrations.quickConnect.claude.steps.finish" tag="li">
                <template #action>
                  <strong class="text-foreground">{{ $t('settings.aiIntegrations.actions.add') }}</strong>
                </template>
              </i18n-t>
              <li>{{ $t('settings.aiIntegrations.quickConnect.claude.steps.authorize') }}</li>
            </ol>
          </div>
        </CollapsibleContent>
      </Collapsible>

      <Collapsible v-model:open="isChatGptOpen">
        <div class="flex items-center justify-between px-4 py-3">
          <div class="flex items-center gap-2">
            <OpenAiLogo class="size-8" />
            <span class="text-sm font-medium">ChatGPT</span>
          </div>
          <div class="flex items-center gap-2">
            <UiButton variant="outline" size="sm" @click="openChatGptSettings">
              {{ $t('settings.aiIntegrations.quickConnect.openSettings') }}
              <ExternalLinkIcon class="size-3" />
            </UiButton>
            <CollapsibleTrigger as-child>
              <UiButton variant="ghost" size="icon-sm">
                <ChevronDownIcon class="size-4 transition-transform" :class="{ 'rotate-180': isChatGptOpen }" />
              </UiButton>
            </CollapsibleTrigger>
          </div>
        </div>
        <CollapsibleContent>
          <div class="border-border border-t px-4 pt-3 pb-4">
            <ol class="text-muted-foreground list-decimal space-y-2 pl-5 text-sm">
              <i18n-t keypath="settings.aiIntegrations.quickConnect.chatgpt.steps.addConnector" tag="li">
                <template #action>
                  <strong class="text-foreground">
                    {{ $t('settings.aiIntegrations.actions.addConnector') }}
                  </strong>
                </template>
              </i18n-t>
              <i18n-t keypath="settings.aiIntegrations.quickConnect.chatgpt.steps.pasteUrl" tag="li">
                <template #value>
                  <ClickToCopy :value="mcpServerUrl" />
                </template>
              </i18n-t>
              <i18n-t keypath="settings.aiIntegrations.quickConnect.chatgpt.steps.clickAdd" tag="li">
                <template #action>
                  <strong class="text-foreground">{{ $t('settings.aiIntegrations.actions.add') }}</strong>
                </template>
              </i18n-t>
              <li>{{ $t('settings.aiIntegrations.quickConnect.chatgpt.steps.authorize') }}</li>
            </ol>
          </div>
        </CollapsibleContent>
      </Collapsible>

      <Collapsible v-model:open="isAntigravityOpen">
        <div class="flex items-center justify-between px-4 py-3">
          <div class="flex items-center gap-2">
            <div class="border-border bg-muted/50 flex size-7 items-center justify-center rounded-md border">
              <TerminalIcon class="text-muted-foreground size-4" />
            </div>
            <span class="text-sm font-medium">Antigravity</span>
          </div>
          <div class="flex items-center gap-2">
            <UiButton variant="outline" size="sm" @click="copyAntigravityConfig">
              <CheckIcon v-if="antigravityCopied" class="size-3" />
              <CopyIcon v-else class="size-3" />
              {{ $t('settings.aiIntegrations.quickConnect.antigravity.copyConfig') }}
            </UiButton>
            <CollapsibleTrigger as-child>
              <UiButton variant="ghost" size="icon-sm">
                <ChevronDownIcon class="size-4 transition-transform" :class="{ 'rotate-180': isAntigravityOpen }" />
              </UiButton>
            </CollapsibleTrigger>
          </div>
        </div>
        <CollapsibleContent>
          <div class="border-border border-t px-4 pt-3 pb-4">
            <ol class="text-muted-foreground list-decimal space-y-2 pl-5 text-sm">
              <i18n-t keypath="settings.aiIntegrations.quickConnect.antigravity.steps.openConfig" tag="li">
                <template #path>
                  <ClickToCopy :value="antigravityConfigPath" />
                </template>
              </i18n-t>
              <li>
                <span>{{ $t('settings.aiIntegrations.quickConnect.antigravity.steps.pasteConfig') }}</span>
                <div class="bg-muted mt-2 flex items-start gap-2 rounded-lg p-3">
                  <ScrollArea class="min-w-0 flex-1" with-horizontal-scrollbar>
                    <pre class="text-foreground text-sm leading-relaxed"><code>{{ antigravityConfig }}</code></pre>
                  </ScrollArea>
                  <DesktopOnlyTooltip :content="$t('settings.aiIntegrations.quickConnect.antigravity.copyConfig')">
                    <UiButton variant="outline" size="icon-sm" @click="copyAntigravityConfig">
                      <CheckIcon v-if="antigravityCopied" class="size-4" />
                      <CopyIcon v-else class="size-4" />
                    </UiButton>
                  </DesktopOnlyTooltip>
                </div>
              </li>
              <li>{{ $t('settings.aiIntegrations.quickConnect.antigravity.steps.restart') }}</li>
              <li>{{ $t('settings.aiIntegrations.quickConnect.antigravity.steps.authorize') }}</li>
            </ol>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </SettingsSection>

    <SettingsSection
      v-if="!config.isSelfHost"
      setting-id="ai-automation"
      :title="$t('settings.aiIntegrations.automation.title')"
    >
      <div class="flex items-center pl-4">
        <ZapierLogo class="size-10 shrink-0" />
        <SettingRow
          class="min-w-0 flex-1 pl-3"
          label="Zapier"
          :description="$t('settings.aiIntegrations.automation.zapierDescription')"
          docs-path="/integrations/zapier/"
        >
          <UiButton
            as="a"
            variant="outline"
            size="sm"
            :href="EXTERNAL_URLS.zapierListing"
            target="_blank"
            rel="noopener"
          >
            {{ $t('settings.aiIntegrations.automation.openZapier') }}
            <ExternalLinkIcon class="size-3" />
          </UiButton>
        </SettingRow>
      </div>
    </SettingsSection>

    <SettingsSection
      setting-id="ai-connected-apps"
      :title="$t('settings.aiIntegrations.connectedApps.title')"
      :description="$t('settings.aiIntegrations.connectedApps.description')"
    >
      <template v-if="isLoading">
        <div v-for="i in 2" :key="i" class="flex items-center justify-between px-4 py-3">
          <div class="flex-1 space-y-2">
            <div class="bg-muted/50 h-5 w-36 animate-pulse rounded" />
            <div class="bg-muted/30 h-3 w-48 animate-pulse rounded" />
            <div class="bg-muted/30 h-3 w-28 animate-pulse rounded" />
          </div>
          <div class="bg-muted/40 h-9 w-16 animate-pulse rounded" />
        </div>
      </template>

      <div v-else-if="!connectedApps?.length" class="text-muted-foreground py-8 text-center text-sm">
        <PlugIcon class="text-muted-foreground mx-auto mb-2 size-8" />
        <p>{{ $t('settings.aiIntegrations.connectedApps.emptyTitle') }}</p>
        <p class="mt-1">{{ $t('settings.aiIntegrations.connectedApps.emptyDescription') }}</p>
      </div>

      <template v-else>
        <div v-for="app in connectedApps" :key="app.clientId" class="flex items-center justify-between gap-4 px-4 py-3">
          <div class="min-w-0 flex-1">
            <div class="text-sm font-medium">{{ app.name || app.clientId }}</div>
            <div class="text-muted-foreground mt-1 text-xs">
              {{ $t('settings.aiIntegrations.connectedApps.connectedAt', { date: formatDate(app.connectedAt) }) }}
              <span v-if="app.lastUsedAt">
                &middot;
                {{ $t('settings.aiIntegrations.connectedApps.lastUsed', { time: formatRelative(app.lastUsedAt) }) }}
              </span>
            </div>
            <div class="text-muted-foreground mt-1 text-xs">
              {{ $t('settings.aiIntegrations.connectedApps.scope', { scopes: formatScopes(app.scopes) }) }}
            </div>
          </div>

          <UiButton variant="soft-destructive" size="sm" :disabled="isRevoking" @click="handleRevoke(app.clientId)">
            {{ $t('settings.aiIntegrations.connectedApps.revoke') }}
          </UiButton>
        </div>
      </template>
    </SettingsSection>
  </div>

  <ResponsiveAlertDialog
    v-model:open="isRevokeDialogOpen"
    :confirm-label="$t('settings.aiIntegrations.revokeDialog.confirm')"
    confirm-variant="destructive"
    @confirm="confirmRevoke"
  >
    <template #title>{{ $t('settings.aiIntegrations.revokeDialog.title') }}</template>
    <template #description>
      {{ $t('settings.aiIntegrations.revokeDialog.description') }}
    </template>
  </ResponsiveAlertDialog>
</template>

<script setup lang="ts">
import { getConnectedApps, getMcpServerUrl, revokeConnectedApp } from '@/api/mcp';
import ClickToCopy from '@/components/common/click-to-copy.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/lib/ui/collapsible';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useNotificationCenter } from '@/components/notification-center';
import { config } from '@/common/config';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { MCP_TOOLSET_LABELS } from '@/common/const/mcp-toolsets';
import { HIDDEN_OAUTH_SCOPES } from '@/common/const/oauth-scopes';
import { useClipboard } from '@vueuse/core';
import { useDateLocale } from '@/composable/use-date-locale';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import ClaudeLogo from '@/assets/icons/logos/claude.svg';
import OpenAiLogo from '@/assets/icons/logos/openai.svg';
import ZapierLogo from '@/assets/icons/logos/zapier.svg';
import { EXTERNAL_URLS } from '@bt/shared/const/external-urls';
import { MCP_OPTIONAL_TOOLSETS, mcpToolsetScope } from '@bt/shared/types';
import { CheckIcon, ChevronDownIcon, CopyIcon, ExternalLinkIcon, PlugIcon, TerminalIcon } from '@lucide/vue';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const queryClient = useQueryClient();

const isClaudeOpen = ref(false);
const isChatGptOpen = ref(false);
const isAntigravityOpen = ref(false);
const isRevokeDialogOpen = ref(false);
const revokeTargetClientId = ref<string | null>(null);

const mcpServerUrl = getMcpServerUrl();
const antigravityConfigPath = '~/.gemini/config/mcp_config.json';
const antigravityConfig = JSON.stringify(
  {
    mcpServers: {
      moneymatter: {
        disabled: false,
        serverUrl: mcpServerUrl,
      },
    },
  },
  null,
  2,
);

const { copy, copied } = useClipboard({ source: mcpServerUrl });
const { copy: copyAntigravity, copied: antigravityCopied } = useClipboard({ source: antigravityConfig });

const { data: connectedApps, isLoading } = useQuery({
  queryKey: VUE_QUERY_CACHE_KEYS.mcpConnectedApps,
  queryFn: getConnectedApps,
  placeholderData: [],
});

const { mutate: revokeMutation, isPending: isRevoking } = useMutation({
  mutationFn: ({ clientId }: { clientId: string }) => revokeConnectedApp({ clientId }),
  onSuccess: () => {
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.mcpConnectedApps });
    addSuccessNotification(t('settings.aiIntegrations.revokeDialog.successNotification'));
  },
  onError: () => {
    addErrorNotification(t('settings.aiIntegrations.revokeDialog.errorNotification'));
  },
  onSettled: () => {
    isRevokeDialogOpen.value = false;
    revokeTargetClientId.value = null;
  },
});

function copyUrl() {
  copy(mcpServerUrl);
  addSuccessNotification(t('settings.aiIntegrations.mcpServer.copiedNotification'));
}

function copyAntigravityConfig() {
  copyAntigravity();
  addSuccessNotification(t('settings.aiIntegrations.quickConnect.antigravity.copiedNotification'));
}

function openClaudeSettings() {
  window.open('https://claude.ai/customize/connectors', '_blank');
}

function openChatGptSettings() {
  window.open('https://chatgpt.com/settings#settings/Connectors', '_blank');
}

const { format, formatDistanceToNow } = useDateLocale();

function formatDate(dateStr: string) {
  return format(new Date(dateStr), 'PP');
}

function formatRelative(dateStr: string) {
  return formatDistanceToNow(new Date(dateStr), { addSuffix: true });
}

function formatScopes(scopes: string[]) {
  const labels: Record<string, string> = {
    'finance:read': t('settings.aiIntegrations.scopes.financeRead'),
    'finance:write': t('settings.aiIntegrations.scopes.financeWrite'),
    'finance:delete': t('settings.aiIntegrations.scopes.financeDelete'),
    'profile:read': t('settings.aiIntegrations.scopes.profileRead'),
    offline_access: t('settings.aiIntegrations.scopes.offlineAccess'),
  };
  return scopes
    .filter((s) => !HIDDEN_OAUTH_SCOPES.has(s))
    .map((s) => labels[s] || toolsetScopeLabel({ scope: s }) || s)
    .join(', ');
}

/** Names the toolset a `toolset:<id>` scope grants, or `null` for any other scope. */
function toolsetScopeLabel({ scope }: { scope: string }): string | null {
  const toolset = MCP_OPTIONAL_TOOLSETS.find((id) => mcpToolsetScope({ toolset: id }) === scope);
  return toolset
    ? t('settings.aiIntegrations.scopes.toolset', { name: t(MCP_TOOLSET_LABELS[toolset].labelKey) })
    : null;
}

function handleRevoke(clientId: string) {
  revokeTargetClientId.value = clientId;
  isRevokeDialogOpen.value = true;
}

function confirmRevoke() {
  if (!revokeTargetClientId.value) return;
  revokeMutation({ clientId: revokeTargetClientId.value });
}
</script>
