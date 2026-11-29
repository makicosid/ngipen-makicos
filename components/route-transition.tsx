"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

const HOME_PATH = "/";
const TALENT_PATH = "/talent-cosplay";
const EXIT_DURATION_MS = 200;

function isTransitionPair(from: string, to: string) {
  return (
    (from === HOME_PATH && to === TALENT_PATH) ||
    (from === TALENT_PATH && to === HOME_PATH)
  );
}

export default function RouteTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const pendingPathRef = useRef<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousPathRef = useRef(pathname);
  const pathnameRef = useRef(pathname);

  useEffect(() => {
    const previousPath = previousPathRef.current;
    previousPathRef.current = pathname;
    pathnameRef.current = pathname;

    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    wrapper.classList.remove(
      "ngipen-route-leaving",
      "ngipen-route-leaving--to-talent",
      "ngipen-route-leaving--to-home",
      "ngipen-route-entering--from-right",
      "ngipen-route-entering--from-left"
    );

    if (!isTransitionPair(previousPath, pathname)) return;

    const enteringClass =
      previousPath === HOME_PATH
        ? "ngipen-route-entering--from-right"
        : "ngipen-route-entering--from-left";

    wrapper.classList.add(enteringClass);
    const animationTimeout = window.setTimeout(() => {
      wrapper.classList.remove(enteringClass);
    }, 480);

    return () => window.clearTimeout(animationTimeout);
  }, [pathname]);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) return;

      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) return;

      const from = pathnameRef.current;
      const to = destination.pathname;
      if (!isTransitionPair(from, to) || from === to) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      event.preventDefault();
      if (pendingPathRef.current) return;

      pendingPathRef.current = to;
      const wrapper = wrapperRef.current;
      wrapper?.classList.remove(
        "ngipen-route-entering--from-right",
        "ngipen-route-entering--from-left"
      );
      wrapper?.classList.add(
        "ngipen-route-leaving",
        to === TALENT_PATH ? "ngipen-route-leaving--to-talent" : "ngipen-route-leaving--to-home"
      );

      timeoutRef.current = window.setTimeout(() => {
        router.push(destination.pathname + destination.search + destination.hash);
        pendingPathRef.current = null;
      }, EXIT_DURATION_MS);
    };

    document.addEventListener("click", handleClick, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    };
  }, [router]);

  return <div ref={wrapperRef} className="ngipen-route-transition-root">{children}</div>;
}
