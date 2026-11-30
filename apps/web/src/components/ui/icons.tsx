// Tabler Icons, outline only (README Iconography). `.mv-icon` sizes and strokes them.
import {
  IconAlertTriangle, IconArrowUpRight, IconArrowsExchange, IconCheck, IconCloud, IconCloudOff,
  IconDeviceFloppy, IconDeviceLaptop, IconHelp, IconMinus, IconRosetteDiscountCheck, IconUser, IconX,
  type Icon as TablerIcon,
} from '@tabler/icons-react';

const wrap = (I: TablerIcon) => function MvIcon({ className = 'mv-icon' }: { className?: string }) {
  return <I className={className} stroke={1.5} aria-hidden="true" focusable="false" />;
};

export const FailIcon = wrap(IconX);
export const UnknownIcon = wrap(IconHelp);
export const PassIcon = wrap(IconCheck);
export const VerifiedIcon = wrap(IconRosetteDiscountCheck);
export const NaIcon = wrap(IconMinus);
export const OnDeviceIcon = wrap(IconDeviceLaptop);
export const CloudIcon = wrap(IconCloud);
export const HumanIcon = wrap(IconUser);
export const TransferIcon = wrap(IconArrowsExchange);
export const ArrowIcon = wrap(IconArrowUpRight);
export const OfflineIcon = wrap(IconCloudOff);
export const LocalIcon = wrap(IconDeviceFloppy);
export const ConflictIcon = wrap(IconAlertTriangle);
