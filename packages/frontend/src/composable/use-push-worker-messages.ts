import { useOpenNotification } from '@/composable/use-open-notification';
import { useWebPush } from '@/composable/use-web-push';
import { ROUTES_NAMES } from '@/routes/constants';
import { PUSH_WORKER_MESSAGE_TYPES, type PushWorkerMessage } from '@/service-worker/handlers';
import { onBeforeUnmount, onMounted } from 'vue';
import { useRouter } from 'vue-router';

const isAppPath = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('/') && !value.startsWith('//');

/**
 * Receives what the push service worker relays to an open window: a notification click, and the new
 * endpoint after the worker re-subscribed on its own. The click is acknowledged on the message port
 * at once; without that answer the worker navigates the window itself.
 */
export const usePushWorkerMessages = () => {
  const router = useRouter();
  const { openNotificationById } = useOpenNotification();
  const { handleEndpointChanged } = useWebPush();

  const handleMessage = (event: MessageEvent<PushWorkerMessage | null | undefined>) => {
    const message = event.data;

    if (message?.type === PUSH_WORKER_MESSAGE_TYPES.endpointChanged) {
      if (typeof message.endpoint === 'string') void handleEndpointChanged({ endpoint: message.endpoint });
      return;
    }

    if (message?.type === PUSH_WORKER_MESSAGE_TYPES.notificationClick) {
      event.ports[0]?.postMessage('ack');

      if (typeof message.notificationId === 'string' && message.notificationId) {
        void openNotificationById({ id: message.notificationId });
      } else if (isAppPath(message.path)) {
        void router.push(message.path);
      } else {
        void router.push({ name: ROUTES_NAMES.home });
      }
    }
  };

  onMounted(() => {
    navigator.serviceWorker?.addEventListener('message', handleMessage);
  });

  onBeforeUnmount(() => {
    navigator.serviceWorker?.removeEventListener('message', handleMessage);
  });

  return { handleMessage };
};
