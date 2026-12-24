import { type FunctionalComponent, h } from 'vue';
import { Translation, type TranslationProps } from 'vue-i18n';

/** `<i18n-t>` on the global messages. The library's default, `parent`, warns on every use because no component here has its own. */
export const I18nT: FunctionalComponent<TranslationProps> = (props, { slots }) =>
  h(Translation, { scope: 'global', ...props }, slots);
I18nT.inheritAttrs = false;
