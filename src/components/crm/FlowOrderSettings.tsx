import { useEffect, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { moveFlowById, moveFlowToPosition, orderFlowsByPreference } from "@/lib/flowBarOrder";

type Flow = { id: string; name?: string | null };

type SortableFlowRowProps = {
  flow: Flow;
  index: number;
  total: number;
  ids: string[];
  onOrderChange: (order: string[]) => void;
};

function SortableFlowRow({ flow, index, total, ids, onOrderChange }: SortableFlowRowProps) {
  const [editingPosition, setEditingPosition] = useState(false);
  const [draftPosition, setDraftPosition] = useState(String(index + 1));
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: flow.id });

  useEffect(() => {
    if (!editingPosition) setDraftPosition(String(index + 1));
  }, [editingPosition, index]);

  const move = (toIndex: number) => {
    onOrderChange(moveFlowToPosition(ids, index, toIndex));
  };

  const confirmPosition = () => {
    const position = Number(draftPosition);
    if (draftPosition.trim() && Number.isInteger(position) && position >= 1 && position <= total) {
      move(position - 1);
    }
    setEditingPosition(false);
  };

  const name = flow.name || "Fluxo sem nome";

  return (
    <div
      ref={setNodeRef}
      data-flow-order-id={flow.id}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative flex items-center gap-1.5 bg-background px-2 py-1.5",
        isDragging && "z-10 rounded-md border border-primary shadow-lg opacity-95",
      )}
    >
      <button
        type="button"
        className="flex h-7 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
        aria-label={`Arrastar ${name}`}
        title="Segure e arraste para mudar a posição"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>

      {editingPosition ? (
        <Input
          autoFocus
          type="number"
          min={1}
          max={total}
          step={1}
          value={draftPosition}
          aria-label={`Nova posição de ${name}`}
          className="h-7 w-12 px-1 text-center text-xs tabular-nums"
          onChange={event => setDraftPosition(event.target.value)}
          onFocus={event => event.currentTarget.select()}
          onBlur={confirmPosition}
          onKeyDown={event => {
            if (event.key === "Enter") {
              event.preventDefault();
              confirmPosition();
            }
            if (event.key === "Escape") setEditingPosition(false);
          }}
        />
      ) : (
        <button
          type="button"
          className="w-7 shrink-0 rounded py-1 text-center text-[11px] font-bold text-muted-foreground tabular-nums hover:bg-muted hover:text-foreground"
          onDoubleClick={() => {
            setDraftPosition(String(index + 1));
            setEditingPosition(true);
          }}
          aria-label={`Posição ${index + 1} de ${name}. Dê dois cliques para alterar`}
          title="Dê dois cliques para digitar a posição"
        >
          {index + 1}º
        </button>
      )}

      <span className="min-w-0 flex-1 truncate text-xs font-medium" title={name}>{name}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7 shrink-0"
        onClick={() => move(index - 1)}
        disabled={index === 0}
        aria-label={`Subir ${name}`}
      >
        <ChevronUp className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7 shrink-0"
        onClick={() => move(index + 1)}
        disabled={index === total - 1}
        aria-label={`Descer ${name}`}
      >
        <ChevronDown className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

export function FlowOrderSettings({ flows, order, onOrderChange }: {
  flows: Flow[];
  order: string[];
  onOrderChange: (order: string[]) => void;
}) {
  const ordered = orderFlowsByPreference(flows, order);
  const ids = ordered.map(flow => flow.id);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) {
      onOrderChange(moveFlowById(ids, String(active.id), String(over.id)));
    }
  };

  return (
    <div>
      <Label className="mb-1 block text-xs font-bold">Ordem dos botões</Label>
      <p className="mb-2 text-[11px] leading-relaxed text-muted-foreground">
        Segure a alça <GripVertical className="inline h-3.5 w-3.5 align-text-bottom" /> e arraste. Para digitar a posição, dê dois cliques no número.
      </p>
      <div className="max-h-72 divide-y overflow-y-auto rounded-md border">
        {ordered.length === 0 ? (
          <div className="p-3 text-center text-xs text-muted-foreground">Nenhum fluxo ativo</div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              {ordered.map((flow, index) => (
                <SortableFlowRow
                  key={flow.id}
                  flow={flow}
                  index={index}
                  total={ordered.length}
                  ids={ids}
                  onOrderChange={onOrderChange}
                />
              ))}
            </SortableContext>
          </DndContext>
        )}
      </div>
    </div>
  );
}
