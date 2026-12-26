/**
 * Single configuration constant for the application identity.
 * Change APP_NAME here (or via VITE_APP_NAME / APP_NAME env) to rename everywhere.
 */
export const APP_NAME = 'Kuzhu Kanakku';
export const APP_NAME_TA = 'குழு கணக்கு';

export const APP_CONFIG = {
  name: APP_NAME,
  nameTa: APP_NAME_TA,
  taglineEn: 'Private, ad-free apartment association record',
  taglineTa: 'விளம்பரமில்லாத, தனிப்பட்ட குடியிருப்பு சங்கக் கணக்கு',
  currency: 'INR',
  currencySymbol: '₹',
  localeDefault: 'en' as 'en' | 'ta',
  version: '1.0.0',
  maxUploadBytes: 5 * 1024 * 1024, // 5 MB
  allowedUploadTypes: [
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'text/csv',
    'text/plain',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
  disclaimerEn:
    'This app is a record-keeping tool only. It handles no money and provides no legal, tax, or accounting advice. Verify all rules against your bylaws, state law, and a qualified professional.',
  disclaimerTa:
    'இந்தச் செயலி பதிவுகளைப் பராமரிக்கும் கருவி மட்டுமே. இது பணத்தைக் கையாள்வதில்லை; சட்ட, வரி அல்லது கணக்கியல் ஆலோசனையை வழங்குவதில்லை. அனைத்து விதிகளையும் உங்கள் சங்கத் துணைவிதிகள், மாநிலச் சட்டம் மற்றும் தகுதிவாய்ந்த நிபுணரிடம் உறுதிப்படுத்தவும்.',
} as const;
