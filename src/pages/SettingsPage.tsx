import React, { useEffect, useState } from 'react';
import { apiGet, apiPut } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Field, SectionHeader } from '../components/Ui';

export const SettingsPage: React.FC = () => {
  const { toast } = useApp();
  const [form, setForm] = useState({
    name: '',
    nameTa: '',
    address: '',
    registrationNo: '',
    bankName: '',
    bankAccountHolder: '',
    bankAccountNumber: '',
    bankIfsc: '',
    upiId: '',
    expenseApprovalThresholdPaise: 1500000,
    quietHoursStart: 21,
    quietHoursEnd: 8,
  });

  useEffect(() => {
    apiGet<{ association: Record<string, unknown> }>('/association')
      .then(({ association: a }) => {
        setForm({
          name: String(a.name || ''),
          nameTa: String(a.name_ta || ''),
          address: String(a.address || ''),
          registrationNo: String(a.registration_no || ''),
          bankName: String(a.bank_name || ''),
          bankAccountHolder: String(a.bank_account_holder || ''),
          bankAccountNumber: '',
          bankIfsc: String(a.bank_ifsc || ''),
          upiId: String(a.upi_id || ''),
          expenseApprovalThresholdPaise: Number(a.expense_approval_threshold_paise || 1500000),
          quietHoursStart: Number(a.quiet_hours_start ?? 21),
          quietHoursEnd: Number(a.quiet_hours_end ?? 8),
        });
      })
      .catch(() => {});
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiPut('/association', form);
    toast('Association settings saved (bank number stored masked).');
  };

  return (
    <div className="space-y-4 max-w-2xl">
      <SectionHeader title="Association Profile & Rules" subtitle="All rules are configurable data. Bank numbers are masked on display." />
      <form onSubmit={save} className="kk-card space-y-2">
        <Field label="Association Name (English)"><input className="kk-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
        <Field label="Association Name (Tamil)"><input className="kk-input" value={form.nameTa} onChange={(e) => setForm({ ...form, nameTa: e.target.value })} /></Field>
        <Field label="Address"><input className="kk-input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
        <Field label="Registration Number"><input className="kk-input" value={form.registrationNo} onChange={(e) => setForm({ ...form, registrationNo: e.target.value })} /></Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Bank Name"><input className="kk-input" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} /></Field>
          <Field label="IFSC"><input className="kk-input" value={form.bankIfsc} onChange={(e) => setForm({ ...form, bankIfsc: e.target.value })} /></Field>
        </div>
        <Field label="Update Bank Account Number (masked automatically)"><input className="kk-input" placeholder="Leave blank to keep existing" value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} /></Field>
        <Field label="Association UPI ID (display QR only)"><input className="kk-input" value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value })} /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Dual Approval (₹)">
            <input className="kk-input tabular-nums" type="number" value={Math.round(form.expenseApprovalThresholdPaise / 100)} onChange={(e) => setForm({ ...form, expenseApprovalThresholdPaise: Number(e.target.value) * 100 })} />
          </Field>
          <Field label="Quiet Start (hr)">
            <input className="kk-input tabular-nums" type="number" min={0} max={23} value={form.quietHoursStart} onChange={(e) => setForm({ ...form, quietHoursStart: Number(e.target.value) })} />
          </Field>
          <Field label="Quiet End (hr)">
            <input className="kk-input tabular-nums" type="number" min={0} max={23} value={form.quietHoursEnd} onChange={(e) => setForm({ ...form, quietHoursEnd: Number(e.target.value) })} />
          </Field>
        </div>
        <button type="submit" className="kk-btn kk-btn-primary w-full mt-2">Save Settings</button>
      </form>
    </div>
  );
};
