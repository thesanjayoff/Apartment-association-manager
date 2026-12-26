/**
 * Reusable Circles & Membership Model
 * -----------------------------------
 * Models multi-association memberships, flat circles, committees,
 * and neighbourhood sharing groups (tools, skills, lost & found).
 * Centralises the Role-Based Permission Matrix enforced on the server.
 */

export type Role =
  | 'admin'
  | 'president'
  | 'secretary'
  | 'treasurer'
  | 'committee'
  | 'auditor'
  | 'resident'
  | 'staff';

export const ALL_ROLES: Role[] = [
  'admin',
  'president',
  'secretary',
  'treasurer',
  'committee',
  'auditor',
  'resident',
  'staff',
];

export type Permission =
  | 'association.manage'
  | 'flats.read_all'
  | 'flats.manage'
  | 'residents.contact_private'
  | 'finance.summary_read'
  | 'finance.own_ledger_read'
  | 'finance.all_dues_read'
  | 'dues.structure_manage'
  | 'dues.bill_generate'
  | 'receipts.record'
  | 'ledger.reverse'
  | 'writeoff.approve'
  | 'expenses.record'
  | 'expenses.approve'
  | 'bank.import'
  | 'reports.full_export'
  | 'period.lock_handover'
  | 'audit.read'
  | 'notices.read'
  | 'notices.publish'
  | 'notices.ack_details_read'
  | 'polls.vote'
  | 'polls.manage'
  | 'complaints.create'
  | 'complaints.manage'
  | 'complaints.private_read'
  | 'contracts.manage'
  | 'assets.manage'
  | 'meetings.manage'
  | 'facilities.book'
  | 'facilities.manage'
  | 'visitors.log'
  | 'community.post'
  | 'community.moderate'
  | 'backups.manage'
  | 'ai.use';

export const PERMISSION_MATRIX: Record<Permission, Role[]> = {
  'association.manage': ['admin', 'president', 'secretary'],
  'flats.read_all': ['admin', 'president', 'secretary', 'treasurer', 'committee', 'auditor', 'staff'],
  'flats.manage': ['admin', 'president', 'secretary'],
  'residents.contact_private': ['admin', 'president', 'secretary', 'treasurer'],
  'finance.summary_read': ['admin', 'president', 'secretary', 'treasurer', 'committee', 'auditor', 'resident'],
  'finance.own_ledger_read': ['admin', 'president', 'secretary', 'treasurer', 'committee', 'resident'],
  'finance.all_dues_read': ['admin', 'president', 'secretary', 'treasurer', 'auditor'],
  'dues.structure_manage': ['admin', 'president', 'treasurer'],
  'dues.bill_generate': ['admin', 'treasurer'],
  'receipts.record': ['admin', 'treasurer'],
  'ledger.reverse': ['admin', 'president', 'treasurer'],
  'writeoff.approve': ['admin', 'president', 'secretary', 'committee'],
  'expenses.record': ['admin', 'treasurer', 'secretary'],
  'expenses.approve': ['admin', 'president', 'secretary', 'committee'],
  'bank.import': ['admin', 'treasurer'],
  'reports.full_export': ['admin', 'president', 'secretary', 'treasurer', 'auditor'],
  'period.lock_handover': ['admin', 'president', 'treasurer'],
  'audit.read': ['admin', 'president', 'secretary', 'treasurer', 'auditor'],
  'notices.read': ['admin', 'president', 'secretary', 'treasurer', 'committee', 'auditor', 'resident', 'staff'],
  'notices.publish': ['admin', 'president', 'secretary', 'committee'],
  'notices.ack_details_read': ['admin', 'president', 'secretary', 'treasurer', 'committee'],
  'polls.vote': ['admin', 'president', 'secretary', 'treasurer', 'committee', 'resident'],
  'polls.manage': ['admin', 'president', 'secretary'],
  'complaints.create': ['admin', 'president', 'secretary', 'treasurer', 'committee', 'resident', 'staff'],
  'complaints.manage': ['admin', 'president', 'secretary', 'treasurer', 'committee', 'staff'],
  'complaints.private_read': ['admin', 'president', 'secretary'],
  'contracts.manage': ['admin', 'president', 'secretary', 'treasurer', 'committee'],
  'assets.manage': ['admin', 'president', 'secretary', 'treasurer', 'committee', 'staff'],
  'meetings.manage': ['admin', 'president', 'secretary'],
  'facilities.book': ['admin', 'president', 'secretary', 'treasurer', 'committee', 'resident'],
  'facilities.manage': ['admin', 'president', 'secretary', 'committee', 'staff'],
  'visitors.log': ['admin', 'president', 'secretary', 'staff', 'resident'],
  'community.post': ['admin', 'president', 'secretary', 'treasurer', 'committee', 'resident'],
  'community.moderate': ['admin', 'president', 'secretary', 'committee'],
  'backups.manage': ['admin', 'president', 'treasurer'],
  'ai.use': ['admin', 'president', 'secretary', 'treasurer', 'committee'],
};

export function hasPermission(role: Role, permission: Permission): boolean {
  const allowed = PERMISSION_MATRIX[permission];
  return Array.isArray(allowed) && allowed.includes(role);
}

export function isOfficeBearer(role: Role): boolean {
  return ['admin', 'president', 'secretary', 'treasurer'].includes(role);
}

export function isCommitteeOrAbove(role: Role): boolean {
  return ['admin', 'president', 'secretary', 'treasurer', 'committee'].includes(role);
}

export function canSeeAllFlatsDues(role: Role): boolean {
  return hasPermission(role, 'finance.all_dues_read');
}

export interface Circle {
  id: string;
  associationId: string;
  slug: string;
  name: string;
  nameTa?: string;
  kind: 'association' | 'block' | 'committee' | 'sharing' | 'staff';
  visibility: 'public_to_members' | 'restricted';
}

export interface Membership {
  id: string;
  userId: string;
  associationId: string;
  flatId: string | null;
  role: Role;
  occupancyType: 'owner' | 'tenant' | 'family' | 'staff' | 'external';
  verified: boolean;
  active: boolean;
}

export function getRoleLabel(role: Role, lang: 'en' | 'ta'): string {
  const labels: Record<Role, { en: string; ta: string }> = {
    admin: { en: 'Admin', ta: 'நிர்வாகி' },
    president: { en: 'President', ta: 'தலைவர்' },
    secretary: { en: 'Secretary', ta: 'செயலாளர்' },
    treasurer: { en: 'Treasurer', ta: 'பொருளாளர்' },
    committee: { en: 'Committee Member', ta: 'குழு உறுப்பினர்' },
    auditor: { en: 'Auditor (Read-only)', ta: 'தணிக்கையாளர் (பார்வை மட்டும்)' },
    resident: { en: 'Resident', ta: 'குடியிருப்பாளர்' },
    staff: { en: 'Staff', ta: 'பணியாளர்' },
  };
  return labels[role][lang];
}
