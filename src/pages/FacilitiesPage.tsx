import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Plus } from 'lucide-react';
import { formatINR } from '../../shared/modules/ledger.js';
import { apiGet, apiPost } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, Field, Modal, SectionHeader } from '../components/Ui';

export const FacilitiesPage: React.FC = () => {
  const { lang, toast } = useApp();
  const [facilities, setFacilities] = useState<Array<Record<string, unknown>>>([]);
  const [bookings, setBookings] = useState<Array<Record<string, unknown>>>([]);
  const [visData, setVisData] = useState<{ visitors: Array<Record<string, unknown>>; moveSlots: Array<Record<string, unknown>>; domesticHelp: Array<Record<string, unknown>> } | null>(null);
  const [openBook, setOpenBook] = useState(false);
  const [facId, setFacId] = useState('fac_hall');
  const [date, setDate] = useState(() => new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('17:00');
  const [endTime, setEndTime] = useState('20:00');
  const [purpose, setPurpose] = useState('');
  const [visName, setVisName] = useState('');
  const [visKind, setVisKind] = useState('visitor');

  const load = useCallback(() => {
    apiGet<{ facilities: Array<Record<string, unknown>>; bookings: Array<Record<string, unknown>> }>('/facilities').then((d) => {
      setFacilities(d.facilities);
      setBookings(d.bookings);
      if (d.facilities.length) setFacId((prev) => prev || String(d.facilities[0].id));
    }).catch(() => {});
    apiGet<typeof visData>('/visitors').then(setVisData).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const book = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiPost('/facilities/bookings', { facilityId: facId, bookingDate: date, startTime, endTime, purpose });
      toast('Booking confirmed (no payment processed by app).');
      setOpenBook(false);
      setPurpose('');
      load();
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  const addVisitor = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiPost('/visitors', { name: visName, kind: visKind });
    toast('Pre-approval logged (auto-retention: 14 days).');
    setVisName('');
    load();
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Facilities, Visitors & Move-In Slots"
        subtitle="Conflict-checked bookings with charges recorded (never processed). No cameras or biometrics."
        actions={
          <div className="flex gap-2">
            <a href="/api/facilities/calendar.ics" className="kk-btn kk-btn-secondary !min-h-[42px] text-xs">
              <Calendar size={15} /> .ics Feed
            </a>
            <button type="button" onClick={() => setOpenBook(true)} className="kk-btn kk-btn-primary !min-h-[42px] text-xs">
              <Plus size={15} /> Book Facility
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {facilities.map((f) => (
          <div key={String(f.id)} className="kk-card space-y-1.5">
            <div className="font-bold text-slate-900">{lang === 'ta' && f.name_ta ? String(f.name_ta) : String(f.name)}</div>
            <div className="text-xs text-slate-600">{lang === 'ta' && f.rules_ta ? String(f.rules_ta) : String(f.rules)}</div>
            <div className="text-xs font-semibold text-[#134e4a]">
              Charge: {Number(f.charge_paise) > 0 ? formatINR(Number(f.charge_paise)) : 'Free'} · Deposit: {formatINR(Number(f.deposit_paise))}
            </div>
          </div>
        ))}
      </div>

      <section className="space-y-2.5">
        <h2 className="font-bold text-base text-slate-900">Upcoming Bookings</h2>
        {bookings.map((b) => (
          <div key={String(b.id)} className="kk-card flex items-center justify-between gap-3">
            <div>
              <div className="font-bold text-sm text-slate-900">{String(b.facility_name)} · {String(b.unit_number)}</div>
              <div className="text-xs text-slate-600">{String(b.booking_date)} · {String(b.start_time)}–{String(b.end_time)} {b.purpose ? `· ${String(b.purpose)}` : ''}</div>
            </div>
            <Badge tone="ok">{String(b.status)}</Badge>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="kk-card space-y-3">
          <h2 className="font-bold text-base text-slate-900">Visitor Pre-Approval (Minimal Data)</h2>
          <form onSubmit={addVisitor} className="flex flex-wrap gap-2">
            <input className="kk-input flex-1 min-w-[140px]" placeholder="Guest / delivery name" value={visName} onChange={(e) => setVisName(e.target.value)} required />
            <select className="kk-input !w-28" value={visKind} onChange={(e) => setVisKind(e.target.value)}>
              <option value="visitor">Guest</option>
              <option value="delivery">Delivery</option>
              <option value="cab">Cab</option>
            </select>
            <button type="submit" className="kk-btn kk-btn-secondary">Add</button>
          </form>
          <p className="text-[11px] text-slate-500">Short retention: visitor logs retain only name, flat, and time for 14 days.</p>
          <div className="divide-y divide-slate-100">
            {visData?.visitors.slice(0, 8).map((v) => (
              <div key={String(v.id)} className="py-2 flex justify-between text-sm">
                <span><strong>{String(v.name)}</strong> ({String(v.unit_number)})</span>
                <Badge tone="neutral">{String(v.kind)}</Badge>
              </div>
            ))}
          </div>
        </div>

        <div className="kk-card space-y-3">
          <h2 className="font-bold text-base text-slate-900">Move-In Slots & Domestic Help</h2>
          {visData?.moveSlots.map((m) => (
            <div key={String(m.id)} className="bg-[#f6f5f0] rounded-lg p-2.5 text-xs">
              <strong>{String(m.unit_number)} ({String(m.move_type)})</strong> · {String(m.slot_date)} {String(m.time_slot)}
              {m.sticker_no ? ` · Sticker: ${String(m.sticker_no)}` : ''}
            </div>
          ))}
          <h3 className="text-xs font-bold uppercase text-slate-600 pt-2">Registered Help (Minimum Fields)</h3>
          {visData?.domesticHelp.map((h) => (
            <div key={String(h.id)} className="text-xs text-slate-700 flex justify-between border-b border-slate-100 pb-1">
              <span><strong>{String(h.name)}</strong> — {String(h.role)}</span>
              <span>Flats: {String(h.flat_ids_csv)}</span>
            </div>
          ))}
        </div>
      </section>

      <Modal open={openBook} onClose={() => setOpenBook(false)} title="Book Facility">
        <form onSubmit={book}>
          <Field label="Facility">
            <select className="kk-input" value={facId} onChange={(e) => setFacId(e.target.value)}>
              {facilities.map((f) => <option key={String(f.id)} value={String(f.id)}>{String(f.name)}</option>)}
            </select>
          </Field>
          <Field label="Date"><input type="date" className="kk-input" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start"><input type="time" className="kk-input" value={startTime} onChange={(e) => setStartTime(e.target.value)} required /></Field>
            <Field label="End"><input type="time" className="kk-input" value={endTime} onChange={(e) => setEndTime(e.target.value)} required /></Field>
          </div>
          <Field label="Purpose"><input className="kk-input" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></Field>
          <button type="submit" className="kk-btn kk-btn-primary w-full">Confirm Booking</button>
        </form>
      </Modal>
    </div>
  );
};
