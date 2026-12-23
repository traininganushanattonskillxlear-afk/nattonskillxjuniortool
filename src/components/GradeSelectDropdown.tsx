import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Layers, Search, X } from 'lucide-react';
import { GRADE_BY_TYPE, GRADE_OPTIONS, type GradeType } from '../types/lesson';

interface GradeSelectDropdownProps {
  value: GradeType;
  onChange: (next: GradeType) => void;
  label?: string;
  id?: string;
}

export function GradeSelectDropdown({
  value,
  onChange,
  label = 'Select Class / Grade',
  id = 'select-class-grade',
}: GradeSelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selected = GRADE_BY_TYPE[value];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GRADE_OPTIONS;
    return GRADE_OPTIONS.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.description.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        opt.searchKeywords.some((kw) => kw.includes(q)),
    );
  }, [query]);

  const combinedMatches = filtered.filter((o) => o.isCombined);
  const individualMatches = filtered.filter((o) => !o.isCombined);
  const orderedMatches = [...individualMatches, ...combinedMatches];

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    } else {
      setQuery('');
    }
  }, [open]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  function handleSelect(gradeType: GradeType) {
    onChange(gradeType);
    setOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(orderedMatches.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = orderedMatches[activeIndex];
      if (target) handleSelect(target.value);
    }
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <label
        htmlFor={id}
        className="block text-sm font-semibold text-[#0F1D36] mb-1.5"
      >
        {label}
      </label>

      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left bg-white border rounded-xl transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B8A94] ${
          open ? 'border-[#0B8A94]' : 'border-[#E2E6EC] hover:border-[#B6C2D2]'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {selected.isCombined && (
              <Layers className="w-4 h-4 text-[#0B8A94] shrink-0" aria-hidden="true" />
            )}
            <span className="font-semibold text-[#0F1D36] text-sm truncate">
              {selected.label}
            </span>
          </div>
          <p className="text-xs text-[#526075] mt-0.5 truncate">
            {selected.description}
          </p>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-[#526075] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={label}
          className="absolute z-40 mt-2 w-full bg-white border border-[#E2E6EC] rounded-xl shadow-lg overflow-hidden"
        >
          <div className="p-2.5 border-b border-[#E2E6EC] flex items-center gap-2 bg-[#F7F8FA]">
            <Search className="w-4 h-4 text-[#526075] shrink-0" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Search Class 4–9 or All Classes..."
              className="w-full bg-transparent text-sm text-[#0F1D36] placeholder:text-[#788699] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="p-1 text-[#526075] hover:text-[#0F1D36]"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto py-1.5">
            {orderedMatches.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-[#526075]">
                No matching class found. Try &ldquo;Class 4&rdquo; or &ldquo;4–9&rdquo;.
              </div>
            ) : (
              <>
                {individualMatches.length > 0 && (
                  <div className="px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-[#526075]">
                    Individual Classes
                  </div>
                )}
                {individualMatches.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = activeIndex === idx;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(opt.value)}
                      className={`w-full px-3.5 py-2.5 flex items-start justify-between gap-3 text-left transition-colors ${
                        isSelected
                          ? 'bg-[#EAF6F7] text-[#0F1D36]'
                          : isHighlighted
                            ? 'bg-[#F7F8FA] text-[#0F1D36]'
                            : 'text-[#0F1D36] hover:bg-[#F7F8FA]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">{opt.label}</div>
                        <div className="text-xs text-[#526075] mt-0.5 line-clamp-1">
                          {opt.description}
                        </div>
                      </div>
                      {isSelected && (
                        <Check className="w-4 h-4 text-[#0B8A94] shrink-0 mt-0.5" />
                      )}
                    </button>
                  );
                })}

                {combinedMatches.length > 0 && (
                  <div className="mt-1.5 pt-1.5 border-t border-[#E2E6EC]">
                    <div className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-[#0B8A94]">
                      Combined Class Option
                    </div>
                    {combinedMatches.map((opt, cIdx) => {
                      const flatIndex = individualMatches.length + cIdx;
                      const isSelected = opt.value === value;
                      const isHighlighted = activeIndex === flatIndex;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          onClick={() => handleSelect(opt.value)}
                          className={`w-full px-3.5 py-3 flex items-start justify-between gap-3 text-left transition-colors ${
                            isSelected
                              ? 'bg-[#EAF6F7] text-[#0F1D36]'
                              : isHighlighted
                                ? 'bg-[#F3FAFA] text-[#0F1D36]'
                                : 'bg-[#F9FCFC] text-[#0F1D36] hover:bg-[#F3FAFA]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F1D36]">
                              <Layers className="w-4 h-4 text-[#0B8A94] shrink-0" />
                              <span>{opt.label}</span>
                            </div>
                            <div className="text-xs text-[#526075] mt-1 leading-relaxed">
                              {opt.description}
                            </div>
                            <div className="text-[11px] font-mono text-[#0B8A94] mt-1 tabular-nums">
                              Levels 1–3 · 5 Video Parts · 18 Differentiated Questions
                            </div>
                          </div>
                          {isSelected && (
                            <Check className="w-4 h-4 text-[#0B8A94] shrink-0 mt-0.5" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#526075]">
        <span className="font-mono">{selected.value}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">
          target_grades: [{selected.targetGrades.map((g) => `"${g}"`).join(', ')}]
        </span>
      </div>
    </div>
  );
}
