import Image from 'next/image';
import Link from 'next/link';
import logo from '../assets/brand/fannan-logo.png';
import type { Locale } from '../lib/i18n';

/** The founder-approved FANNAN logo. Never recolor, redraw, mirror or re-proportion it (the file keeps its aspect ratio via CSS height only). */
export function BrandLogo({ locale, label, variant = 'header' }: { locale: Locale; label: string; variant?: 'header' | 'footer' }) {
  return (
    <Link className={`brand-logo brand-logo--${variant}`} href={`/${locale}`} aria-label={label}>
      <Image src={logo} alt="" priority={variant === 'header'} sizes="(max-width: 47.9375rem) 3rem, 4rem" />
    </Link>
  );
}
