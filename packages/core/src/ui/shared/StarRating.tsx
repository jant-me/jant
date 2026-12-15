/**
 * Star Rating (read-only)
 *
 * Displays a 0.5-5 star rating inline (in 0.5 increments). Returns null when no
 * rating is set.
 */

import type { FC } from "hono/jsx";

const STAR_FULL_PATH =
  "M12 2.25l2.92 5.91 6.53.95-4.72 4.6 1.11 6.5L12 17.14l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.25z";
const STAR_HALF_PATH =
  "M12 2.25L9.08 8.16 2.55 9.11 7.27 13.71 6.16 20.21 12 17.14Z";

interface StarRatingProps {
  rating?: number;
}

export const StarRating: FC<StarRatingProps> = ({ rating }) => {
  if (!rating || rating <= 0) return null;

  const stars = [1, 2, 3, 4, 5];

  return (
    <div class="post-rating" aria-label={`${rating} out of 5`}>
      {stars.map((n) => {
        const isFilled = rating >= n;
        const isHalf = !isFilled && rating >= n - 0.5;
        return (
          <span
            class={
              isFilled
                ? "post-star-filled"
                : isHalf
                  ? "post-star-half"
                  : "post-star-empty"
            }
          >
            <svg class="post-star-icon" viewBox="0 0 24 24" aria-hidden="true">
              {isHalf ? (
                <>
                  <path class="post-star-half-bg" d={STAR_FULL_PATH} />
                  <path class="post-star-half-fg" d={STAR_HALF_PATH} />
                </>
              ) : (
                <path d={STAR_FULL_PATH} fill="currentColor" />
              )}
            </svg>
          </span>
        );
      })}
    </div>
  );
};
