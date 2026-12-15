import { PORTFOLIO_TYPE } from '@bt/shared/types/investments';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import { PNG_1X1_DATA_URL, WEBP_1X1_DATA_URL } from '@tests/fixtures/logo-images';
import * as helpers from '@tests/helpers';

describe('Update Portfolio Service E2E', () => {
  describe('PUT /investments/portfolios/:id', () => {
    describe('Logo', () => {
      it('sets, swaps, recolors, keeps and clears the logo, and stores and deletes an uploaded image', async () => {
        const created = await helpers.createPortfolio({ raw: true });
        expect(created.logoDomain).toBeNull();

        const noMonogram = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { logoColor: '#7355be' },
        });
        expect(noMonogram.statusCode).toBe(ERROR_CODES.ValidationError);

        const twoTypes = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { logoDomain: 'vanguard.com', logoInitials: 'VG' },
        });
        expect(twoTypes.statusCode).toBe(ERROR_CODES.ValidationError);

        const withBrand = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { logoDomain: 'vanguard.com' },
          raw: true,
        });
        expect(withBrand.logoDomain).toBe('vanguard.com');

        const renamed = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { name: 'Renamed' },
          raw: true,
        });
        expect(renamed).toMatchObject({ name: 'Renamed', logoDomain: 'vanguard.com' });

        const withMonogram = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { logoInitials: 'VG', logoColor: '#7355be' },
          raw: true,
        });
        expect(withMonogram).toMatchObject({ logoDomain: null, logoInitials: 'VG', logoColor: '#7355be' });

        const recolored = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { logoColor: '#16a34a' },
          raw: true,
        });
        expect(recolored).toMatchObject({ logoInitials: 'VG', logoColor: '#16a34a' });

        const cleared = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { logoDomain: null, logoInitials: null, logoIcon: null },
          raw: true,
        });
        expect(cleared).toMatchObject({ logoDomain: null, logoInitials: null, logoColor: null, logoIcon: null });

        const listed = await helpers.listPortfolios({ raw: true });
        expect(listed.data.find((portfolio) => portfolio.id === created.id)?.logoDomain).toBeNull();

        await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { logoInitials: 'VG', logoColor: '#7355be' },
          raw: true,
        });
        const uploaded = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { logoImage: PNG_1X1_DATA_URL },
          raw: true,
        });
        expect(uploaded).toMatchObject({ logoDomain: null, logoInitials: null, logoColor: null, logoIcon: null });
        expect(await helpers.isLogoImageStored({ id: uploaded.logoImageId! })).toBe(true);

        const replaced = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { logoImage: WEBP_1X1_DATA_URL },
          raw: true,
        });
        expect(replaced.logoImageId).not.toBe(uploaded.logoImageId);
        expect(await helpers.isLogoImageStored({ id: uploaded.logoImageId! })).toBe(false);

        await helpers.deletePortfolio({ portfolioId: created.id, raw: true });
        expect(await helpers.isLogoImageStored({ id: replaced.logoImageId! })).toBe(true);

        await helpers.deletePortfolio({ portfolioId: created.id, force: true, raw: true });
        expect(await helpers.isLogoImageStored({ id: replaced.logoImageId! })).toBe(false);
      });
    });

    describe('Success cases', () => {
      it('should perform multiple successful update operations', async () => {
        // Create a single portfolio for all update tests
        const createResponse = await helpers.createPortfolio({
          payload: { name: 'Test Portfolio', description: 'Initial description' },
        });
        const createdPortfolio = helpers.extractResponse(createResponse);

        // Test 1: Update portfolio name
        const nameUpdateResponse = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { name: 'Updated Portfolio Name' },
        });

        expect(nameUpdateResponse.statusCode).toBe(200);
        const nameUpdatedPortfolio = helpers.extractResponse(nameUpdateResponse);
        expect(nameUpdatedPortfolio.name).toBe('Updated Portfolio Name');
        expect(nameUpdatedPortfolio.id).toBe(createdPortfolio.id);

        // Test 2: Update portfolio type
        const typeUpdateResponse = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { portfolioType: PORTFOLIO_TYPE.retirement },
        });

        expect(typeUpdateResponse.statusCode).toBe(200);
        const typeUpdatedPortfolio = helpers.extractResponse(typeUpdateResponse);
        expect(typeUpdatedPortfolio.portfolioType).toBe(PORTFOLIO_TYPE.retirement);
        expect(typeUpdatedPortfolio.name).toBe('Updated Portfolio Name'); // Should retain previous update

        // Test 3: Update description
        const descUpdateResponse = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { description: 'Updated description' },
        });

        expect(descUpdateResponse.statusCode).toBe(200);
        const descUpdatedPortfolio = helpers.extractResponse(descUpdateResponse);
        expect(descUpdatedPortfolio.description).toBe('Updated description');

        // Test 4: Update isEnabled status
        const enabledUpdateResponse = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { isEnabled: false },
        });

        expect(enabledUpdateResponse.statusCode).toBe(200);
        const enabledUpdatedPortfolio = helpers.extractResponse(enabledUpdateResponse);
        expect(enabledUpdatedPortfolio.isEnabled).toBe(false);

        // Test 5: Update multiple fields at once
        const multiUpdateResponse = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: {
            name: 'Multi-field Update',
            portfolioType: PORTFOLIO_TYPE.savings,
            description: 'Multi-field description',
            isEnabled: true,
          },
        });

        expect(multiUpdateResponse.statusCode).toBe(200);
        const multiUpdatedPortfolio = helpers.extractResponse(multiUpdateResponse);
        expect(multiUpdatedPortfolio.name).toBe('Multi-field Update');
        expect(multiUpdatedPortfolio.portfolioType).toBe(PORTFOLIO_TYPE.savings);
        expect(multiUpdatedPortfolio.description).toBe('Multi-field description');
        expect(multiUpdatedPortfolio.isEnabled).toBe(true);

        // Test 6: Set description to null
        const nullDescResponse = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { description: null },
        });

        expect(nullDescResponse.statusCode).toBe(200);
        const nullDescPortfolio = helpers.extractResponse(nullDescResponse);
        expect(nullDescPortfolio.description).toBeNull();

        // Test 7: Update portfolio with its own name (should succeed)
        const sameNameResponse = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { name: 'Multi-field Update' }, // Same as current name
        });

        expect(sameNameResponse.statusCode).toBe(200);
        const sameNamePortfolio = helpers.extractResponse(sameNameResponse);
        expect(sameNamePortfolio.name).toBe('Multi-field Update');
      });

      it('should set, uppercase, keep across unrelated updates, and reset displayCurrencyCode', async () => {
        const createResponse = await helpers.createPortfolio({
          payload: { name: 'Display Currency Portfolio' },
        });
        const createdPortfolio = helpers.extractResponse(createResponse);

        await helpers.addUserCurrencyByCode({ code: 'EUR', raw: true });

        // Lowercase input is normalized to the uppercase currency code
        const setResponse = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { displayCurrencyCode: 'eur' },
        });

        expect(setResponse.statusCode).toBe(200);
        expect(helpers.extractResponse(setResponse).displayCurrencyCode).toBe('EUR');

        // An update payload without the displayCurrencyCode key must not reset it
        const nameUpdateResponse = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { name: 'Renamed Portfolio' },
        });

        expect(nameUpdateResponse.statusCode).toBe(200);
        const renamedPortfolio = helpers.extractResponse(nameUpdateResponse);
        expect(renamedPortfolio.name).toBe('Renamed Portfolio');
        expect(renamedPortfolio.displayCurrencyCode).toBe('EUR');

        // Null resets back to the user's base currency
        const resetResponse = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { displayCurrencyCode: null },
        });

        expect(resetResponse.statusCode).toBe(200);
        expect(helpers.extractResponse(resetResponse).displayCurrencyCode).toBeNull();
      }, 30000);

      it('should set, preserve across unrelated updates, and clear externalUrl', async () => {
        const created = await helpers.createPortfolio({
          payload: { name: 'URL Portfolio' },
          raw: true,
        });
        expect(created.externalUrl).toBeNull();

        const withUrl = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { externalUrl: 'https://investor.vanguard.com/' },
          raw: true,
        });
        expect(withUrl.externalUrl).toBe('https://investor.vanguard.com/');

        const renamed = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { name: 'Renamed URL Portfolio' },
          raw: true,
        });
        expect(renamed.name).toBe('Renamed URL Portfolio');
        expect(renamed.externalUrl).toBe('https://investor.vanguard.com/');

        const cleared = await helpers.updatePortfolio({
          portfolioId: created.id,
          payload: { externalUrl: null },
          raw: true,
        });
        expect(cleared.externalUrl).toBeNull();

        const listed = await helpers.listPortfolios({ raw: true });
        expect(listed.data.find((p) => p.id === created.id)?.externalUrl).toBeNull();
      });
    });

    describe('Error cases', () => {
      it('should return 404 when portfolio does not exist', async () => {
        const response = await helpers.updatePortfolio({
          portfolioId: generateRandomRecordId(),
          payload: { name: 'New Name' },
        });

        expect(response.statusCode).toBe(ERROR_CODES.NotFoundError);
      });

      it('allows updating a portfolio to a name another portfolio already uses', async () => {
        // Mirrors the create-side test — duplicate names are intentionally
        // permitted now (uniqueness constraint dropped in
        // 20260524000000-drop-portfolios-unique-name).
        const firstResponse = await helpers.createPortfolio({
          payload: { name: 'First Portfolio' },
        });
        expect(firstResponse.statusCode).toBe(200);

        const secondResponse = await helpers.createPortfolio({
          payload: { name: 'Second Portfolio' },
        });
        const secondPortfolio = helpers.extractResponse(secondResponse);

        const response = await helpers.updatePortfolio({
          portfolioId: secondPortfolio.id,
          payload: { name: 'First Portfolio' },
        });

        expect(response.statusCode).toBe(200);
      });
    });

    describe('Validation cases', () => {
      it('should return ValidationError for an empty payload, invalid type/name, bad display currency and invalid portfolioId', async () => {
        const createResponse = await helpers.createPortfolio();
        const createdPortfolio = helpers.extractResponse(createResponse);

        const emptyPayload = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: {},
        });
        expect(emptyPayload.statusCode).toBe(ERROR_CODES.ValidationError);

        const invalidType = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { portfolioType: 'invalid' as PORTFOLIO_TYPE },
        });
        expect(invalidType.statusCode).toBe(ERROR_CODES.ValidationError);

        const emptyName = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { name: '' },
        });
        expect(emptyName.statusCode).toBe(ERROR_CODES.ValidationError);

        const unconnectedCurrency = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { displayCurrencyCode: 'PLN' },
        });
        expect(unconnectedCurrency.statusCode).toBe(ERROR_CODES.ValidationError);

        const malformedCurrency = await helpers.updatePortfolio({
          portfolioId: createdPortfolio.id,
          payload: { displayCurrencyCode: 'EURO' },
        });
        expect(malformedCurrency.statusCode).toBe(ERROR_CODES.ValidationError);

        const invalidPortfolioId = await helpers.updatePortfolio({
          portfolioId: 'invalid' as unknown as string,
          payload: { name: 'Test' },
        });
        expect(invalidPortfolioId.statusCode).toBe(ERROR_CODES.ValidationError);

        for (const badUrl of [
          'ftp://broker.example',
          'javascript:alert(1)',
          'not-a-url',
          '',
          `https://broker.example/${'a'.repeat(2049)}`,
        ]) {
          const invalidUrl = await helpers.updatePortfolio({
            portfolioId: createdPortfolio.id,
            payload: { externalUrl: badUrl },
          });
          expect(invalidUrl.statusCode).toBe(ERROR_CODES.ValidationError);
        }
      }, 30000);
    });
  });
});
