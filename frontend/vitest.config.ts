import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      include: [
        'src/api/authTypes.ts',
        'src/api/config.ts',
        'src/api/garment3d.ts',
        'src/api/money.ts',
        'src/api/ordersApi.ts',
        'src/api/paymentsApi.ts',
        'src/api/payosApi.ts',
        'src/api/privateClient.ts',
        'src/api/reviewsApi.ts',
        'src/api/shoppingApi.ts',
        'src/api/tryonApi.ts',
        'src/services/cartEvents.ts',
        'src/services/favoriteStorage.ts',
        'src/services/refundIntent.ts',
        'src/utils/ar/bodyOccluder.ts',
        'src/utils/ar/clothPhysics.ts',
        'src/utils/ar/pose3DSolver.ts',
        'src/pages/admin/adminPermissions.ts',
        'src/components/commerce/CustomerRefunds.tsx',
        'src/components/common/ToastContainer.tsx',
        'src/components/ui/EmptyState.tsx',
      ],
      exclude: [
        '**/*.test.ts',
        '**/*.test.tsx',
        '**/*.d.ts',
        '**/*.css',
      ],
    },
  },
});
