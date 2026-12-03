'use client';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import AutoScroll from 'embla-carousel-auto-scroll';
import { useReducedMotionPreference } from './reducedMotion';
import { LazyMotion, domAnimation, m } from 'motion/react';

export interface Slide {
  id: string;
  content: ReactNode;
}
interface Props {
  label: string;
  slides: Slide[];
  autoScroll?: boolean;
}
export function Carousel({ label, slides, autoScroll = false }: Props) {
  const viewportId = useId();
  const prefersReduced = useReducedMotionPreference();
  const plugins = useMemo(
    () =>
      autoScroll
        ? [AutoScroll({ playOnInit: false, stopOnMouseEnter: true, stopOnInteraction: true })]
        : [],
    [autoScroll],
  );
  const [viewport, api] = useEmblaCarousel(
    { loop: true, breakpoints: { '(prefers-reduced-motion: reduce)': { duration: 0 } } },
    plugins,
  );
  const [selected, setSelected] = useState(0);
  const [playing, setPlaying] = useState(false);
  const pointerIntent = useRef<boolean | null>(null);
  const rotation = api?.plugins().autoScroll;
  const multiple = slides.length > 1;
  useEffect(() => {
    if (!api) return;
    const update = () => setSelected(api.selectedScrollSnap());
    const play = () => setPlaying(true);
    const pause = () => setPlaying(false);
    const onVisibility = () => {
      if (document.hidden) rotation?.stop();
    };
    api.on('select', update).on('reInit', update).on('autoScroll:play', play).on('autoScroll:stop', pause);
    document.addEventListener('visibilitychange', onVisibility);
    update();
    if (
      multiple &&
      rotation &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !document.hidden
    )
      rotation.play();
    return () => {
      rotation?.stop();
      api
        .off('select', update)
        .off('reInit', update)
        .off('autoScroll:play', play)
        .off('autoScroll:stop', pause);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [api, rotation, multiple]);
  useEffect(() => {
    if (prefersReduced) rotation?.stop();
  }, [prefersReduced, rotation]);
  if (!slides.length) return null;
  function advance(direction: 'next' | 'previous') {
    rotation?.stop();
    if (direction === 'next') api?.scrollNext(Boolean(prefersReduced));
    else api?.scrollPrev(Boolean(prefersReduced));
  }
  return (
    <section
      aria-label={label}
      aria-roledescription="carousel"
      className="mx-auto max-w-page p-panel"
      onFocusCapture={() => rotation?.stop()}
    >
      <h2 className="mb-copy font-serif text-title">{label}</h2>
      {multiple && autoScroll && (
        <button
          type="button"
          className="mb-copy underline"
          disabled={!api || Boolean(prefersReduced)}
          onPointerDown={() => {
            pointerIntent.current = !playing;
          }}
          onPointerCancel={() => {
            pointerIntent.current = null;
          }}
          onClick={() => {
            const shouldPlay = pointerIntent.current ?? !playing;
            pointerIntent.current = null;
            if (shouldPlay && !prefersReduced) rotation?.play(0);
            else rotation?.stop();
          }}
        >
          {playing ? 'Pause scrolling' : 'Start scrolling'}
        </button>
      )}
      <div
        id={viewportId}
        ref={viewport}
        className="overflow-hidden"
        tabIndex={multiple ? 0 : undefined}
        aria-label="Slides"
        role="group"
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            advance(event.key === 'ArrowRight' ? 'next' : 'previous');
          }
        }}
      >
        <div className="flex touch-pan-y">
          {slides.map((slide, index) => (
            <div
              key={slide.id}
              inert={Boolean(api) && selected !== index}
              aria-hidden={Boolean(api) && selected !== index ? true : undefined}
              role="group"
              aria-label={index + 1 + ' of ' + slides.length}
              aria-roledescription="slide"
              className="min-w-0 basis-full shrink-0 grow-0"
            >
              {slide.content}
            </div>
          ))}
        </div>
      </div>
      {multiple && (
        <>
          <div className="mt-copy flex items-center gap-copy">
            <button
              type="button"
              className="underline"
              aria-controls={viewportId}
              disabled={!api}
              onClick={() => advance('previous')}
            >
              Previous
            </button>
            <button
              type="button"
              className="underline"
              aria-controls={viewportId}
              disabled={!api}
              onClick={() => advance('next')}
            >
              Next
            </button>
            <span aria-live={playing ? 'off' : 'polite'} aria-atomic="true">
              Slide {selected + 1} of {slides.length}
            </span>
          </div>
          <LazyMotion features={domAnimation}>
            <m.div
              aria-hidden="true"
              className="mt-copy h-1 origin-left bg-forest"
              initial={false}
              animate={{ scaleX: (selected + 1) / slides.length }}
              transition={{ duration: prefersReduced ? 0 : 0.18 }}
            />
          </LazyMotion>
        </>
      )}
    </section>
  );
}
