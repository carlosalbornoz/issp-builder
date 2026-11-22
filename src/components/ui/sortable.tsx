"use client";

/**
 * Drag-to-reorder infrastructure (built on @dnd-kit), replacing the old
 * up/down ReorderButtons everywhere (II-A concerns, III-D systems, III-E
 * projects, Part IV year pages, Cycle View — plan 2026-10-03, on kosinix's
 * line-item operations as the foundation).
 *
 * SortableList owns one DndContext per list; each row calls useSortableRow
 * and renders DragHandle. The write-back is the caller's: onReorder receives
 * (activeId, overId) and applies the surface's rule — a plain reorder for
 * II-A/III-D/III-E, moveWithinCategory for Part IV year pages, and the
 * cycle-wide write for Cycle View.
 *
 * Interaction rules (usability principles 9, 13):
 * - Pointer drags need 6px of movement before they start, so a tap never
 *   drags — and DragHandle swallows its own click, so a tap (or a drop)
 *   never opens the row's edit drawer.
 * - Keyboard: focus the handle, Space picks up, arrows move, Space drops,
 *   Esc cancels (sortableKeyboardCoordinates).
 * - 28px handle on desktop, 40px on coarse pointers; touch-action: none on
 *   the handle only, so the rest of the row still scrolls on phones.
 * - Drags are locked to the vertical axis.
 */

import { createElement, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";

export function SortableList({
  ids,
  onReorder,
  disabled = false,
  overlay,
  children,
}: {
  /** Ordered ids of this list's rows (what a drop position means). */
  ids: string[];
  /** Write-back: receives (activeId, overId); decides the semantics. */
  onReorder: (activeId: string, overId: string) => void;
  /** Disable every handle in the list (e.g. Cycle View while searching). */
  disabled?: boolean;
  /** Optional compact copy that follows the pointer for tall rows
   *  (II-A concern cards); receives the active row's id. */
  overlay?: (activeId: string) => React.ReactNode;
  children: React.ReactNode;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  // 6px of movement before a drag starts — a tap stays a tap.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      onDragStart={(e: DragStartEvent) => setActiveId(String(e.active.id))}
      onDragEnd={(e: DragEndEvent) => {
        setActiveId(null);
        const { active, over } = e;
        if (over && active.id !== over.id) onReorder(String(active.id), String(over.id));
      }}
      onDragCancel={() => setActiveId(null)}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={disabled}>
        {children}
      </SortableContext>
      {overlay && activeId !== null && <DragOverlay dropAnimation={null}>{overlay(activeId)}</DragOverlay>}
    </DndContext>
  );
}

/** Per-row hook: spread handleProps onto DragHandle, apply style + setNodeRef
 *  to the row element, and dim the row while it is being dragged. */
export function useSortableRow(id: string, disabled = false) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  return {
    handleProps: { ...attributes, ...listeners },
    setNodeRef,
    // Translate (not full Transform) — rows shouldn't scale while dragging.
    style: { transform: CSS.Translate.toString(transform), transition },
    isDragging,
  };
}

/** What SortableRowShell passes to its children render-prop. */
export interface SortableRowApi {
  /** Spread onto DragHandle. */
  handleProps: React.HTMLAttributes<HTMLButtonElement> & Record<string, unknown>;
  isDragging: boolean;
}

/**
 * One sortable row. Wrap each row element (a div for card/list rows, a tr
 * for table rows); inside, render <DragHandle handleProps={…} /> wherever
 * the surface wants the handle. The row dims while it is being dragged.
 */
export function SortableRowShell({
  id,
  disabled = false,
  as = "div",
  className,
  props,
  children,
}: {
  id: string;
  disabled?: boolean;
  /** Element to render — "div" for card/list rows, "tr" inside tables. */
  as?: "div" | "tr";
  className?: string;
  /** Extra element props (data-* attributes etc.), spread onto the row. */
  props?: Record<string, unknown>;
  children: (sortable: SortableRowApi) => React.ReactNode;
}) {
  const { handleProps, setNodeRef, style, isDragging } = useSortableRow(id, disabled);
  return createElement(
    as,
    { ref: setNodeRef, style, className: cn(className, isDragging && "opacity-50"), ...props },
    children({ handleProps, isDragging })
  );
}

export function DragHandle({
  label,
  handleProps,
  className,
  disabled,
  disabledTitle,
}: {
  /** What moves, for the aria-label: "line 3" → "Drag to reorder line 3". */
  label: string;
  /** Spread from useSortableRow().handleProps. */
  handleProps: React.HTMLAttributes<HTMLButtonElement> & Record<string, unknown>;
  className?: string;
  disabled?: boolean;
  /** Tooltip while disabled (e.g. "Clear the search box to reorder"). */
  disabledTitle?: string;
}) {
  return (
    <button
      type="button"
      aria-label={`Drag to reorder ${label}`}
      title={disabled && disabledTitle ? disabledTitle : "Drag to reorder (or focus and press Space, then arrow keys)"}
      // touch-action: none on the handle ONLY — the rest of the row still
      // scrolls on phones. 28px desktop / 40px coarse (usability principle 13).
      className={cn(
        "shrink-0 inline-flex h-7 w-7 coarse:h-10 coarse:w-10 touch-none items-center justify-center rounded-md text-muted-foreground/70 transition-all hover:bg-muted hover:text-foreground cursor-grab active:cursor-grabbing disabled:pointer-events-none disabled:opacity-30",
        className,
      )}
      disabled={disabled}
      {...handleProps}
      // A tap on the handle must not open the row's edit drawer.
      onClick={(e) => e.stopPropagation()}
    >
      <GripVertical className="h-3.5 w-3.5 coarse:h-4 coarse:w-4" />
    </button>
  );
}
