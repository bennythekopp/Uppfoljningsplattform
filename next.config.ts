import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }];
  },
  outputFileTracingIncludes: { '/api/planning-guide': ['./app/private-guides/**/*'] },
  serverExternalPackages: ['pdfkit', 'exceljs'],
  // Netlify sets CONTEXT (production, deploy-preview, branch-deploy) during the build.
  env: { NEXT_PUBLIC_DEPLOY_CONTEXT: process.env.CONTEXT || 'local' },
};

export default nextConfig;
