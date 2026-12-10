import { type VNode, defineComponent, h } from 'vue';

const ALLOWED_TAGS = new Set(['p', 'strong', 'em', 'b', 'i', 'ul', 'ol', 'li', 'br']);
const DROPPED_TAGS = new Set(['script', 'style', 'template']);

const toVNodes = ({ nodes }: { nodes: NodeListOf<ChildNode> }): (VNode | string)[] =>
  Array.from(nodes).flatMap((node) => {
    if (node.nodeType === Node.TEXT_NODE) return [node.textContent ?? ''];
    if (!(node instanceof Element)) return [];
    const tag = node.tagName.toLowerCase();
    if (DROPPED_TAGS.has(tag)) return [];
    const children = toVNodes({ nodes: node.childNodes });
    return ALLOWED_TAGS.has(tag) ? [h(tag, children)] : children;
  });

/** Renders translated HTML through a tag allowlist with every attribute dropped, so community translations can't inject markup. */
export default defineComponent({
  name: 'RichText',
  props: { html: { type: String, required: true } },
  setup: (props) => () => toVNodes({ nodes: new DOMParser().parseFromString(props.html, 'text/html').body.childNodes }),
});
