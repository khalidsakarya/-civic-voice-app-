import React from 'react';
import { MapPin } from 'lucide-react';
import { caProvinceContactOffices, telHref } from '../utils/caProvinceContacts';

const day = (iso) => new Date(iso).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const host = (u) => { try { return new URL(u).hostname.replace(/^www\d?\./, ''); } catch (_) { return u; } };

const Phone = ({ label, value, link = true }) => {
  const href = link ? telHref(value) : null;
  return (
    <div className="flex items-center gap-1.5 mb-1.5">
      <span className="text-gray-400 text-[11px]">{label}</span>
      {href ? <a href={href} className="text-xs text-blue-600 hover:underline">{value}</a> : <span className="text-xs text-gray-700">{value}</span>}
    </div>
  );
};

/** Contact Information for a Canadian province or territory: only the details stored in Firestore, with their source. */
export default function CaProvinceContactInfo({ contactInfo = null, contactOffices = null }) {
  const data = caProvinceContactOffices({ contactInfo, contactOffices });
  if (!data) return null;
  return (
    <div className="mt-6 bg-white rounded-2xl shadow-elegant overflow-hidden" data-testid="ca-province-contacts">
      <div className="px-5 pt-5 pb-3">
        <h2 className="text-sm font-bold text-gray-600 uppercase tracking-wide">Contact Information</h2>
        {(data.checkedAt || data.sourceUrl) && (
          <p className="text-xs text-gray-400 mt-1" data-testid="ca-province-contacts-source">
            {data.checkedAt && <>From the official website, as of {day(data.checkedAt)}. </>}
            {data.sourceUrl && <a href={data.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">Source: {host(data.sourceUrl)} ↗</a>}
          </p>
        )}
      </div>
      <div className="px-5 pb-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {data.offices.map((o, i) => (
          <div key={`${o.label}-${i}`} className="bg-gray-50 rounded-xl p-4" data-testid="ca-province-contact-office">
            <p className="text-xs font-bold text-gray-600 uppercase tracking-wide mb-2">{o.label}</p>
            {o.address && (
              <div className="flex items-start gap-1.5 mb-1.5">
                <MapPin className="w-3.5 h-3.5 text-gray-400 flex-shrink-0 mt-0.5" />
                <p className="text-xs text-gray-700 leading-snug">{o.address}</p>
              </div>
            )}
            {o.phone && <Phone label="📞" value={o.phone} />}
            {o.tty && <Phone label="TTY" value={o.tty} />}
            {o.fax && <Phone label="Fax" value={o.fax} link={false} />}
            {o.email && (
              <div className="flex items-center gap-1.5">
                <span className="text-gray-400 text-[11px]">✉️</span>
                <a href={`mailto:${o.email}`} className="text-xs text-blue-600 hover:underline truncate">{o.email}</a>
              </div>
            )}
            {o.note && <p className="text-[11px] text-gray-500 mt-1.5">{o.note}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
