"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function Navigation() {
  const pathname = usePathname();

  return (
    <nav className="bg-white/80 backdrop-blur-md shadow-sm border-b border-slate-200/60 sticky top-0 z-50">
      <div className="max-w-[1920px] mx-auto px-6">
        <div className="flex justify-between items-center h-16">
          <div className="flex items-center space-x-8">
            <Link
              href="/"
              className="text-xl font-bold bg-gradient-to-r from-blue-600 to-blue-700 bg-clip-text text-transparent"
            >
              SIGNET
            </Link>

            <div className="flex space-x-2">
              <Link
                href="/"
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  pathname === "/"
                    ? "bg-blue-600 text-white shadow-md shadow-blue-200"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                Graph View
              </Link>
              <Link
                href="/search"
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  pathname === "/search"
                    ? "bg-blue-600 text-white shadow-md shadow-blue-200"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                Search
              </Link>
              <Link
                href="/repurpose"
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  pathname === "/repurpose"
                    ? "bg-blue-600 text-white shadow-md shadow-blue-200"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                Drug Repurposing
              </Link>
            </div>
          </div>
        </div>
      </div>
    </nav>
  );
}
