import { Heart, Info, RotateCcw, Star, X } from 'lucide-react';
import { useApp } from '../state';

interface Props {
  disabled: boolean;
  canUndo: boolean;
  onUndo: () => void;
  onPass: () => void;
  onSuper: () => void;
  onLike: () => void;
  onInfo: () => void;
}

/** Always left-to-right so the buttons match the swipe directions (left = pass, right = like). */
export function ActionBar({ disabled, canUndo, onUndo, onPass, onSuper, onLike, onInfo }: Props) {
  const { t } = useApp();
  return (
    <div className="action-bar" dir="ltr">
      <button className="act act-sm act-undo" onClick={onUndo} disabled={!canUndo} aria-label={t('action.undo')} title={`${t('action.undo')} (Backspace)`}>
        <RotateCcw size={20} strokeWidth={2.6} />
      </button>
      <button className="act act-lg act-pass" onClick={onPass} disabled={disabled} aria-label={t('action.pass')} title={`${t('action.pass')} (←)`}>
        <X size={34} strokeWidth={3} />
      </button>
      <button className="act act-sm act-super" onClick={onSuper} disabled={disabled} aria-label={t('action.super')} title={`${t('action.super')} (↑)`}>
        <Star size={22} strokeWidth={2.6} fill="currentColor" />
      </button>
      <button className="act act-lg act-like" onClick={onLike} disabled={disabled} aria-label={t('action.like')} title={`${t('action.like')} (→)`}>
        <Heart size={32} strokeWidth={2.6} fill="currentColor" />
      </button>
      <button className="act act-sm act-info" onClick={onInfo} disabled={disabled} aria-label={t('action.details')} title={`${t('action.details')} (Enter)`}>
        <Info size={22} strokeWidth={2.6} />
      </button>
    </div>
  );
}
