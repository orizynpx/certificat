"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useReducer,
  type ReactNode,
} from "react";
import {
  createDatasetState,
  datasetReducer,
  getActivePreviewRow,
  hasAnyDatasetData,
  validateDatasetState,
  type DatasetState,
  type DatasetValidation,
} from "@/lib/datasets/dataset-state";
import type { DelimiterOption } from "@/lib/datasets/parser";

export interface UploadDatasetFileInput {
  name: string;
  rawText: string;
  source: "csv" | "txt";
  delimiter: DelimiterOption;
  hasHeaderRow: boolean;
}

export interface DatasetContextValue {
  state: DatasetState;
  validation: DatasetValidation;
  hasData: boolean;
  activePreviewRow: Record<string, string> | null;
  pasteIntoField: (
    targetFieldKey: string,
    rawText: string,
    delimiter?: DelimiterOption,
  ) => void;
  setFieldText: (fieldKey: string, text: string) => void;
  uploadFileText: (input: UploadDatasetFileInput) => void;
  updateUploadOptions: (
    delimiter: DelimiterOption,
    hasHeaderRow: boolean,
  ) => void;
  setRowIndex: (rowIndex: number) => void;
  undoDistribution: () => void;
  clearDataset: () => void;
  setManualSampleValue: (fieldKey: string, value: string) => void;
}

const DatasetContext = createContext<DatasetContextValue | null>(null);

export interface DatasetProviderProps {
  orderedFieldKeys: readonly string[];
  initialManualSampleData?: Record<string, string>;
  children: ReactNode;
}

/**
 * Shared ephemeral in-memory dataset provider for one open design (T033).
 *
 * Guarantees per `data-model.md` and `contracts/dataset-ui-contract.md`:
 * - Lives solely in React client memory; zero database, cookie, localStorage,
 *   sessionStorage, or IndexedDB persistence.
 * - Reconciles `orderedFieldKeys` whenever dynamic placeholder layers change,
 *   preserving matching keys, clearing removed keys, leaving added keys empty,
 *   and surfacing `syncWarning` when data already existed.
 */
export function DatasetProvider({
  orderedFieldKeys,
  initialManualSampleData,
  children,
}: DatasetProviderProps) {
  const [state, dispatch] = useReducer(
    datasetReducer,
    orderedFieldKeys,
    (initialKeys) => createDatasetState(initialKeys, initialManualSampleData),
  );

  // Reconcile immediately when ordered placeholder keys change (React-documented
  // render-phase adjustment; avoids stale keys and useEffect setState cascades).
  const needsReconcile =
    orderedFieldKeys.length !== state.orderedFieldKeys.length ||
    orderedFieldKeys.some((key, idx) => key !== state.orderedFieldKeys[idx]);

  if (needsReconcile) {
    dispatch({
      type: "RECONCILE_FIELD_KEYS",
      orderedFieldKeys: [...orderedFieldKeys],
    });
  }

  const validation = useMemo(() => validateDatasetState(state), [state]);
  const hasData = useMemo(() => hasAnyDatasetData(state), [state]);
  const activePreviewRow = useMemo(() => getActivePreviewRow(state), [state]);

  const pasteIntoField = useCallback(
    (targetFieldKey: string, rawText: string, delimiter?: DelimiterOption) => {
      dispatch({
        type: "PASTE_INTO_FIELD",
        targetFieldKey,
        rawText,
        delimiter,
      });
    },
    [],
  );

  const setFieldText = useCallback((fieldKey: string, text: string) => {
    dispatch({
      type: "SET_FIELD_TEXT",
      fieldKey,
      text,
    });
  }, []);

  const uploadFileText = useCallback((input: UploadDatasetFileInput) => {
    dispatch({
      type: "UPLOAD_FILE_TEXT",
      name: input.name,
      rawText: input.rawText,
      source: input.source,
      delimiter: input.delimiter,
      hasHeaderRow: input.hasHeaderRow,
    });
  }, []);

  const updateUploadOptions = useCallback(
    (delimiter: DelimiterOption, hasHeaderRow: boolean) => {
      dispatch({
        type: "UPDATE_UPLOAD_OPTIONS",
        delimiter,
        hasHeaderRow,
      });
    },
    [],
  );

  const setRowIndex = useCallback((rowIndex: number) => {
    dispatch({
      type: "SET_ROW_INDEX",
      rowIndex,
    });
  }, []);

  const undoDistribution = useCallback(() => {
    dispatch({ type: "UNDO_DISTRIBUTION" });
  }, []);

  const clearDataset = useCallback(() => {
    dispatch({ type: "CLEAR_DATASET" });
  }, []);

  const setManualSampleValue = useCallback(
    (fieldKey: string, value: string) => {
      dispatch({
        type: "SET_MANUAL_SAMPLE_VALUE",
        fieldKey,
        value,
      });
    },
    [],
  );

  const value = useMemo<DatasetContextValue>(
    () => ({
      state,
      validation,
      hasData,
      activePreviewRow,
      pasteIntoField,
      setFieldText,
      uploadFileText,
      updateUploadOptions,
      setRowIndex,
      undoDistribution,
      clearDataset,
      setManualSampleValue,
    }),
    [
      state,
      validation,
      hasData,
      activePreviewRow,
      pasteIntoField,
      setFieldText,
      uploadFileText,
      updateUploadOptions,
      setRowIndex,
      undoDistribution,
      clearDataset,
      setManualSampleValue,
    ],
  );

  return (
    <DatasetContext.Provider value={value}>{children}</DatasetContext.Provider>
  );
}

export function useDataset(): DatasetContextValue {
  const ctx = useContext(DatasetContext);
  if (!ctx) {
    throw new Error("useDataset must be used within a DatasetProvider.");
  }
  return ctx;
}
