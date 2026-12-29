// Configuración centralizada de planes, cuotas y cohorte beta para Dinamicx
// Modifica aquí las constantes para ajustar cuotas sin duplicar valores en el frontend.

export const KB = 1024;
export const MB = 1024 * KB;
export const GB = 1024 * MB;

// Cuota configurable para la cohorte beta gratuita (5 GB = 5368709120 bytes, alineado con firestore.rules)
export const BETA_FREE_QUOTA_GB = 5;
export const BETA_MAX_FILE_SIZE_MB = 50; // Tope actual del bucket gratuito en Supabase Storage

export const CAPACITY_THRESHOLDS = {
    WARN_RATIO: 0.80,  // Alerta amarilla preventiva al 80%
    BLOCK_RATIO: 0.95  // Bloqueo preventivo de transferencias al 95% para evitar alcanzar el 100%
};

export const BETA_COHORT_CONFIG = {
    collection: 'config_sistema',
    docId: 'beta_cohort',
    maxFreeUsers: 50,
    freeQuotaBytes: BETA_FREE_QUOTA_GB * GB,
    maxFileSizeBytes: BETA_MAX_FILE_SIZE_MB * MB,
    betaRegistrationOpen: true,
    cohortTag: 'beta-50-v1'
};

export const PLANS = {
    free: {
        tier: 'free',
        aliases: ['free', 'beta_free', 'gratis'],
        name: 'Beta Gratis',
        badgeText: `Gratis (${BETA_FREE_QUOTA_GB}GB)`,
        quotaBytes: BETA_FREE_QUOTA_GB * GB,
        maxFileSizeBytes: BETA_MAX_FILE_SIZE_MB * MB,
        storageProvider: 'supabase',
        billingStatus: 'free_beta',
        priceLabel: '$0 / mes'
    },
    pro: {
        tier: 'pro',
        aliases: ['pro'],
        name: 'Dinamicx Pro',
        badgeText: 'Pro (200GB)',
        quotaBytes: 200 * GB,
        maxFileSizeBytes: 2 * GB,
        storageProvider: 'r2',
        billingStatus: 'active',
        priceLabel: '$4.99 / mes'
    },
    blaze: {
        tier: 'blaze',
        aliases: ['blaze', 'business', 'biz'],
        name: 'Dinamicx Business / Blaze',
        badgeText: 'Business (500GB)',
        quotaBytes: 500 * GB,
        maxFileSizeBytes: 5 * GB,
        storageProvider: 'r2',
        billingStatus: 'active',
        priceLabel: '$14.99 / mes'
    }
};

export const resolvePlan = (perfil = {}) => {
    const rawTier = String(perfil?.planTier || perfil?.plan || 'free').trim().toLowerCase();

    let basePlan = PLANS.free;
    if (PLANS.blaze.aliases.some((alias) => rawTier.includes(alias))) {
        basePlan = PLANS.blaze;
    } else if (PLANS.pro.aliases.some((alias) => rawTier.includes(alias))) {
        basePlan = PLANS.pro;
    }

    const quotaBytes = typeof perfil?.quotaBytes === 'number' && perfil.quotaBytes > 0
        ? perfil.quotaBytes
        : basePlan.quotaBytes;

    const maxFileSizeBytes = typeof perfil?.maxFileSizeBytes === 'number' && perfil.maxFileSizeBytes > 0
        ? perfil.maxFileSizeBytes
        : basePlan.maxFileSizeBytes;

    const storageProvider = perfil?.storageProvider || basePlan.storageProvider;

    return {
        ...basePlan,
        quotaBytes,
        maxFileSizeBytes,
        storageProvider,
        billingStatus: perfil?.billingStatus || basePlan.billingStatus
    };
};

export const formatBytes = (bytes = 0) => {
    if (bytes < KB) return `${bytes} B`;
    if (bytes < MB) return `${(bytes / KB).toFixed(1)} KB`;
    if (bytes < GB) return `${(bytes / MB).toFixed(2)} MB`;
    return `${(bytes / GB).toFixed(2)} GB`;
};

export const formatQuotaLabel = (bytes) => {
    const gb = bytes / GB;
    if (gb >= 1) {
        return Number.isInteger(gb) ? `${gb}GB` : `${gb.toFixed(1)}GB`;
    }
    const mb = bytes / MB;
    return `${Math.round(mb)}MB`;
};
