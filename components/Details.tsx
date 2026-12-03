'use client';
import { useState } from 'react';
import { MapPin, Phone, Lock, User, Clock, Navigation, PhoneOff } from 'lucide-react';
import { phoneDigits, timeWindow, titleCase } from '@/lib/format';

type Platform = 'ios' | 'android' | 'other';
const detectPlatform = (): Platform => {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
};

/** Opens the phone's maps app directly (no new browser tab inside the installed app). */
const navigationLink = (platform: Platform, address: string) => {
  const q = encodeURIComponent(address);
  if (platform === 'ios') return `maps://?daddr=${q}`;
  if (platform === 'android') return `geo:0,0?q=${q}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${q}`;
};

export default function Details({ item }) {
  // only rendered in the browser (after the stop loads from the phone), so this is safe
  const [platform] = useState<Platform>(() => (typeof navigator === 'undefined' ? 'other' : detectPlatform()));

  const name = item?.requestor;
  const phone = item?.phone && phoneDigits(item.phone) ? item.phone : null; // never a made-up number
  const gate = item?.gate_code && String(item.gate_code).trim() && item.gate_code !== 'N/A' ? item.gate_code : null;
  const timeText = timeWindow(item);
  const address = `${item.street}, ${item.city}, ${item.state} ${item.zipcode}`;
  // Google Maps link: opens the Google Maps app when installed (universal link)
  const googleLink = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;

  return (
    <div className="space-y-3 text-slate-900">
      {item.comment && (
        <div className="rounded-2xl bg-white p-4">
          <p className="mb-1 text-sm font-semibold text-slate-600">Notes</p>
          <p className="text-base font-medium leading-snug">{item.comment}</p>
        </div>
      )}

      <div className="divide-y divide-slate-100 rounded-2xl bg-white">
        {timeText && (
          <div className="flex min-h-12 items-center gap-3 px-4 py-2">
            <Clock className="h-5 w-5 shrink-0 text-amber-600" aria-hidden />
            <span className="font-semibold text-amber-900">Time window: {timeText}</span>
          </div>
        )}
        <div className="flex min-h-12 items-center gap-3 px-4 py-2">
          <User className="h-5 w-5 shrink-0 text-slate-600" aria-hidden />
          <span>{name || <span className="text-slate-600">No contact name</span>}</span>
        </div>
        {gate && (
          <div className="flex min-h-12 items-center gap-3 px-4 py-2">
            <Lock className="h-5 w-5 shrink-0 text-slate-600" aria-hidden />
            <span>Gate code: <strong>{gate}</strong></span>
          </div>
        )}
        <div className="flex min-h-12 items-center gap-3 px-4 py-2">
          <MapPin className="h-5 w-5 shrink-0 text-slate-600" aria-hidden />
          <span>{titleCase(item.street)}, {titleCase(item.city)} {item.state} {item.zipcode}</span>
        </div>
      </div>

      {phone ? (
        <a
          href={`tel:${phoneDigits(phone)}`}
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-green-700 px-4 text-base font-semibold text-white"
        >
          <Phone className="h-5 w-5" aria-hidden /> Call {phone}
        </a>
      ) : (
        <div className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-white px-4 text-sm text-slate-600">
          <PhoneOff className="h-4 w-4" aria-hidden /> No phone on file
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <a
          href={navigationLink(platform, address)}
          {...(platform === 'other' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-slate-800 px-3 text-base font-semibold text-white"
        >
          <Navigation className="h-5 w-5" aria-hidden /> Navigate
        </a>
        <a
          href={googleLink}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900"
        >
          <MapPin className="h-5 w-5" aria-hidden /> Google Maps
        </a>
      </div>
    </div>
  );
}
