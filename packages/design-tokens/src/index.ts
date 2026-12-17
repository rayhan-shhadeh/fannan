export const tokens = {
  color: {
    brandBlue: '#0F3D5E', heritageGreen: '#6B8E23', creativeOrange: '#E67E22', sandyBeige: '#F5EFE4',
    embroideryCrimson: '#8C1D40', freshMint: '#BDE5C8', success: '#2E7D32', warning: '#F9A825',
    error: '#D32F2F', info: '#1976D2', textPrimary: '#1B1B1B', textSecondary: '#5C5C5C',
    surfacePrimary: '#FFFFFF', borderDefault: '#EAEAEA',
  },
  typography: {
    displayArabic: 'Noto Kufi Arabic', bodyArabic: 'Noto Sans Arabic', latin: 'DM Sans',
    weightRegular: 400, weightMedium: 500, weightSemibold: 600, weightBold: 700,
  },
  spacing: { 1: 4, 2: 8, 4: 16, 6: 24, 8: 32, 12: 48, 16: 64, 20: 80 },
  radius: { sm: 8, md: 12, lg: 16, pill: 999 },
  breakpoint: { sm: 640, md: 768, lg: 1024, xl: 1280, xxl: 1440 },
  accessibility: { minTouchTarget: 44, minTextContrast: 4.5, minLargeTextContrast: 3 },
} as const;

export type DesignTokens = typeof tokens;
export type BrandColor = keyof DesignTokens['color'];
