type Props = {
  title: string;
  bannerImageUrl: string | null | undefined;
  availabilityLabel?: string;
  eventDateLabel: string;
  startTimeLabel?: string;
  endTimeLabel?: string;
  locationCity: string;
  venueName?: string | null;
  compact?: boolean;
  className?: string;
};

/**
 * Magical event banner with live date/time/location overlay
 * (editable via admin — not baked into the image).
 */
export default function EventHeroBanner({
  title,
  bannerImageUrl,
  availabilityLabel,
  eventDateLabel,
  startTimeLabel,
  endTimeLabel,
  locationCity,
  venueName,
  compact = false,
  className = "",
}: Props) {
  const timeBit =
    startTimeLabel && startTimeLabel !== "Time TBC"
      ? endTimeLabel && endTimeLabel !== "Time TBC"
        ? `${startTimeLabel} – ${endTimeLabel}`
        : startTimeLabel
      : null;

  const meta = [eventDateLabel, timeBit, venueName || locationCity]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      className={`relative overflow-hidden ${compact ? "aspect-[16/9] rounded-3xl" : "min-h-[42vh] sm:min-h-[48vh]"} ${className}`}
    >
      {bannerImageUrl ? (
        <img
          src={bannerImageUrl}
          alt=""
          className="absolute inset-0 w-full h-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-pinkSoft via-white to-amber-50" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-ink/75 via-ink/30 to-ink/10" />
      <div
        className={`relative z-10 flex h-full flex-col justify-end ${
          compact ? "p-5 sm:p-6" : "container-px max-w-5xl mx-auto pt-28 sm:pt-36 pb-10 sm:pb-12"
        }`}
      >
        {availabilityLabel && (
          <p className="text-[10px] sm:text-xs uppercase tracking-[0.22em] text-white/85 font-medium">
            {availabilityLabel}
          </p>
        )}
        <h1
          className={`font-display text-white drop-shadow-sm ${
            compact
              ? "text-2xl sm:text-3xl mt-1 leading-tight"
              : "text-4xl sm:text-5xl lg:text-6xl mt-2"
          }`}
        >
          {title}
        </h1>
        <p
          className={`text-white/90 ${
            compact ? "mt-2 text-sm" : "mt-3 text-base sm:text-lg max-w-2xl"
          }`}
        >
          {meta}
        </p>
      </div>
    </div>
  );
}
