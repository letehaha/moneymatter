import { ApiErrorResponseError } from '@/js/errors';
import { API_ERROR_CODES } from '@bt/shared/types';

import { usePushActions } from './use-push-actions';

const { mockEnable, mockDisable, mockSuccess, mockError, mockInfo, mockInvalidate } = vi.hoisted(() => ({
  mockInvalidate: vi.fn(),
  mockEnable: vi.fn(),
  mockDisable: vi.fn(),
  mockSuccess: vi.fn(),
  mockError: vi.fn(),
  mockInfo: vi.fn(),
}));

vi.mock('@/composable/use-web-push', () => ({
  useWebPush: () => ({ enable: mockEnable, disable: mockDisable }),
}));
vi.mock('@/composable/data-queries/web-push', () => ({ useInvalidatePushDevices: () => mockInvalidate }));
vi.mock('@/components/notification-center', () => ({
  useNotificationCenter: () => ({
    addSuccessNotification: mockSuccess,
    addErrorNotification: mockError,
    addInfoNotification: mockInfo,
  }),
}));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key } } }));

const PREFIX = 'settings.notifications.thisDevice.toasts';

describe('usePushActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('confirms a successful enable with a success toast', async () => {
    mockEnable.mockResolvedValue('enabled');

    await usePushActions().turnOn();

    expect(mockSuccess).toHaveBeenCalledWith(`${PREFIX}.enabled`);
    expect(mockError).not.toHaveBeenCalled();
  });

  it.each([
    ['denied', mockError, 'denied'],
    ['failed', mockError, 'failed'],
    ['dismissed', mockInfo, 'dismissed'],
    ['tap-again', mockInfo, 'tapAgain'],
  ])('answers an enable result of %s with its own toast', async (result, toast, key) => {
    mockEnable.mockResolvedValue(result);

    await usePushActions().turnOn();

    expect(toast).toHaveBeenCalledWith(`${PREFIX}.${key}`);
    expect(mockSuccess).not.toHaveBeenCalled();
  });

  it('shows the server message once when the subscribe request is refused, else the generic text', async () => {
    mockEnable.mockRejectedValueOnce(
      new ApiErrorResponseError('Too many requests', {
        code: API_ERROR_CODES.tooManyRequests,
        message: 'Too many requests',
      }),
    );

    await usePushActions().turnOn();

    expect(mockError).toHaveBeenCalledExactlyOnceWith('Too many requests');

    mockError.mockClear();
    mockEnable.mockRejectedValueOnce(new Error('offline'));

    await usePushActions().turnOn();

    expect(mockError).toHaveBeenCalledExactlyOnceWith(`${PREFIX}.failed`);
  });

  it('confirms a disable with a success toast', async () => {
    mockDisable.mockResolvedValue(undefined);

    await usePushActions().turnOff();

    expect(mockSuccess).toHaveBeenCalledWith(`${PREFIX}.disabled`);
  });

  it('shows an error toast when the disable throws', async () => {
    mockDisable.mockRejectedValue(new Error('network'));

    await usePushActions().turnOff();

    expect(mockError).toHaveBeenCalledWith(`${PREFIX}.disableFailed`);
    expect(mockSuccess).not.toHaveBeenCalled();
    // A half-failed removal must not leave a stale row in the device list.
    expect(mockInvalidate).toHaveBeenCalledOnce();
  });
});
