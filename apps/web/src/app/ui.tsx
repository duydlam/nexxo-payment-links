// nexxo-fp: 0c7c41e1

import type { MouseEvent, ReactNode } from 'react';
import { Box, Chip, Typography } from '@mui/material';
import CheckRounded from '@mui/icons-material/CheckRounded';
import ScheduleRounded from '@mui/icons-material/ScheduleRounded';
import CancelOutlined from '@mui/icons-material/CancelOutlined';
import HourglassEmptyRounded from '@mui/icons-material/HourglassEmptyRounded';
import type { InvoiceStatus } from './api';

export function Brand({ light = false }: { light?: boolean }) {
  return (
    <span className={`brand ${light ? 'brand-light' : ''}`}>
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 36 36" fill="none">
          <path d="M8 23.5 15.6 11h5.1L13 23.5H8Z" fill="currentColor" />
          <path d="m16 25 9.6-14h3.2L19.3 25H16Z" fill="currentColor" />
          <path d="M10 11h4.1L8 21v-5.8L10 11Z" fill="currentColor" opacity=".7" />
        </svg>
      </span>
      <span className="brand-name">
        nexxo<span className="brand-dot">.</span>
      </span>
      <span className="brand-divider" />
      <span className="brand-product">Payment Links</span>
    </span>
  );
}

export function LinkTo({
  href,
  navigate,
  children,
  className,
}: {
  href: string;
  navigate: (path: string) => void;
  children: ReactNode;
  className?: string;
}) {
  function click(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    navigate(href);
  }
  return (
    <a className={className} href={href} onClick={click}>
      {children}
    </a>
  );
}

const statusDetails = {
  unpaid: { label: 'unpaid', tone: 'unpaid', icon: <span className="status-dot" /> },
  pending: { label: 'pending', tone: 'pending', icon: <ScheduleRounded /> },
  paid: { label: 'paid', tone: 'paid', icon: <CheckRounded /> },
  cancelled: { label: 'cancelled', tone: 'cancelled', icon: <CancelOutlined /> },
  expired: { label: 'expired', tone: 'expired', icon: <HourglassEmptyRounded /> },
};

export function StatusChip({ status }: { status: InvoiceStatus }) {
  const details = statusDetails[status] || statusDetails.unpaid;
  return (
    <Chip
      className={`status-chip ${details.tone}`}
      size="small"
      icon={details.icon}
      label={details.label}
    />
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Box className="empty-state">
      <Box className="empty-icon">{icon}</Box>
      <Typography component="h3" className="empty-title">
        {title}
      </Typography>
      <Typography className="empty-copy">{children}</Typography>
      {action}
    </Box>
  );
}

export function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 560 330" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="sheet" x1="91" y1="66" x2="421" y2="274" gradientUnits="userSpaceOnUse">
          <stop stopColor="#315e50" />
          <stop offset="1" stopColor="#183d33" />
        </linearGradient>
        <linearGradient
          id="front"
          x1="107"
          y1="68"
          x2="386"
          y2="255"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#407a61" />
          <stop offset=".56" stopColor="#265845" />
          <stop offset="1" stopColor="#174235" />
        </linearGradient>
        <linearGradient
          id="accent"
          x1="88"
          y1="68"
          x2="401"
          y2="245"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#d7ff91" />
          <stop offset="1" stopColor="#a8e867" />
        </linearGradient>
        <filter id="shadow" x="-40%" y="-40%" width="180%" height="200%">
          <feGaussianBlur in="SourceAlpha" stdDeviation="16" />
          <feOffset dy="18" />
          <feComponentTransfer>
            <feFuncA type="linear" slope=".34" />
          </feComponentTransfer>
          <feMerge>
            <feMergeNode />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g opacity=".28" stroke="#8dc9a3" strokeWidth="1">
        <ellipse cx="279" cy="180" rx="269" ry="121" transform="rotate(-15 279 180)" />
        <ellipse cx="279" cy="180" rx="239" ry="98" transform="rotate(-15 279 180)" />
        <ellipse cx="279" cy="180" rx="210" ry="79" transform="rotate(-15 279 180)" />
      </g>
      <g transform="rotate(-9 271 166)" filter="url(#shadow)">
        <rect x="114" y="73" width="322" height="184" rx="19" fill="url(#sheet)" stroke="#5e9274" />
        <rect x="104" y="64" width="322" height="184" rx="19" fill="url(#front)" stroke="#8db498" />
        <path
          d="M104 91a27 27 0 0 1 27-27h268a27 27 0 0 1 27 27"
          stroke="#b6d8ac"
          strokeOpacity=".5"
        />
        <rect
          x="126"
          y="87"
          width="41"
          height="41"
          rx="12"
          fill="#a9e875"
          fillOpacity=".17"
          stroke="#a9e875"
          strokeOpacity=".45"
        />
        <g stroke="#d0fa89" strokeWidth="2.6" strokeLinecap="round">
          <path d="m145 101 3-3a6 6 0 0 1 8 8l-4 4a6 6 0 0 1-8 0" />
          <path d="m148 114-3 3a6 6 0 0 1-8-8l4-4a6 6 0 0 1 8 0" />
        </g>
        <text
          x="180"
          y="104"
          fill="#e4f5d3"
          fontSize="13"
          fontWeight="600"
          fontFamily="Arial, sans-serif"
        >
          Payment link
        </text>
        <rect x="180" y="112" width="85" height="4" rx="2" fill="#98bba3" opacity=".6" />
        <path d="M126 143h278" stroke="#85b399" strokeOpacity=".4" />
        <text x="126" y="170" fill="#bed7c2" fontSize="11" fontFamily="Arial, sans-serif">
          Số tiền thanh toán
        </text>
        <text
          x="126"
          y="199"
          fill="#f1f8df"
          fontSize="25"
          fontWeight="700"
          fontFamily="Arial, sans-serif"
        >
          1,250.00
        </text>
        <text
          x="238"
          y="199"
          fill="#c1d8b9"
          fontSize="11"
          fontWeight="600"
          fontFamily="Arial, sans-serif"
        >
          USD
        </text>
        <rect x="126" y="218" width="126" height="5" rx="2.5" fill="#91bba0" opacity=".65" />
        <rect x="126" y="229" width="80" height="4" rx="2" fill="#91bba0" opacity=".4" />
      </g>
      <g transform="translate(400 195) rotate(10)">
        <rect width="102" height="49" rx="15" fill="url(#accent)" stroke="#e3ffae" />
        <circle cx="23" cy="24.5" r="11" fill="#295441" />
        <path
          d="m18 24 4 4 7-8"
          stroke="#d2ff8d"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text
          x="40"
          y="29"
          fill="#234532"
          fontSize="13"
          fontWeight="700"
          fontFamily="Arial, sans-serif"
        >
          paid
        </text>
      </g>
      <circle cx="61" cy="102" r="4" fill="#bded81" />
      <circle cx="494" cy="97" r="3" fill="#b9e783" opacity=".7" />
    </svg>
  );
}
