/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === 'production';

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com${isProd ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://tasktrack-budget.firebaseapp.com${isProd ? '' : ' ws: wss:'}`,
  "frame-src 'self' https://tasktrack-budget.firebaseapp.com https://apis.google.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  ...(isProd ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: contentSecurityPolicy,
  },
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  },
  ...(isProd
    ? [
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=31536000; includeSubDomains',
        },
      ]
    : []),
];

const nextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
  experimental: {
    serverActions: {
      allowedOrigins: ['budget.hueynet.ca'],
    },
    // Prevent Node-only AI libraries from being bundled for the browser
    serverComponentsExternalPackages: [
      'genkit',
      '@genkit-ai/ai',
      '@genkit-ai/core',
      '@genkit-ai/dotprompt',
      'handlebars',
      'require-in-the-middle'
    ],
  },

  // 3. Webpack configuration for Cloud Workstations environment
  webpack: (config, { isServer }) => {
    // Resolve issues with Node-specific modules (fs, path, etc.) when building the client
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        module: false,
        path: false,
        os: false,
      };
    }

    // 4. Force the Hot Module Replacement (HMR) to use the workstation's proxy
    config.watchOptions = {
      poll: 1000,   // Check for changes every second
      aggregateTimeout: 300,
    };

    return config;
  },
};

export default nextConfig;