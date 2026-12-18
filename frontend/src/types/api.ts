// Типы 1-в-1 с Pydantic-схемами бэкенда (backend/app/schemas/*).

export type MaterialType = 'PLA' | 'PETG' | 'ABS' | 'TPU' | 'ASA' | 'PA';
export type OrderStatus = 'new' | 'approved' | 'printing' | 'done' | 'delivered' | 'cancelled';

// --- auth ---
export interface UserRegisterRequest {
  email: string;
  password: string;
  studio_name?: string;
  default_electricity_rate?: number;
  default_labor_rate?: number;
}

export interface UserLoginRequest {
  email: string;
  password: string;
}

export interface UserResponse {
  id: string;
  email: string;
  studio_name: string;
  default_electricity_rate: number;
  default_labor_rate: number;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: UserResponse;
}

// --- presets ---
export interface PrinterPresetCreate {
  name: string;
  power_watts: number;
  purchase_price: number;
  lifespan_hours: number;
  nozzle_diameter: number;
  build_x: number;
  build_y: number;
  build_z: number;
  is_default: boolean;
}

export type PrinterPresetUpdate = Partial<PrinterPresetCreate>;

export interface PrinterPresetResponse {
  id: string;
  user_id: string;
  name: string;
  power_watts: number;
  purchase_price: number;
  lifespan_hours: number;
  nozzle_diameter: number;
  build_x: number;
  build_y: number;
  build_z: number;
  is_default: boolean;
}

export interface FilamentPresetCreate {
  name: string;
  material_type: MaterialType;
  density_g_cm3: number;
  price_per_kg: number;
  color_hex: string;
  is_default: boolean;
}

export type FilamentPresetUpdate = Partial<FilamentPresetCreate>;

export interface FilamentPresetResponse {
  id: string;
  user_id: string;
  name: string;
  material_type: MaterialType;
  density_g_cm3: number;
  price_per_kg: number;
  color_hex: string;
  is_default: boolean;
}

export interface SeedDefaultPresetsResponse {
  printers_added: number;
  filaments_added: number;
}

// --- quotes ---
export interface QuoteCalculateRequest {
  printer_id: string;
  filament_id: string;
  volume_cm3?: number | null;
  manual_weight_g?: number | null;
  infill_percent: number;
  print_hours: number;
  quantity: number;
  defect_rate_percent: number;
  labor_hours: number;
  markup_percent: number;
  electricity_rate?: number | null;
  labor_rate?: number | null;
  overhang_percent?: number;
  include_supports?: boolean;
}

export interface QuoteCalculateResponse {
  weight_per_unit_g: number;
  total_weight_g: number;
  weight_source: string;
  total_print_hours: number;
  supports_weight_g: number;
  material_cost: number;
  supports_cost: number;
  electricity_cost: number;
  depreciation_cost: number;
  labor_cost: number;
  base_cost: number;
  defect_reserve_cost: number;
  cost_price: number;
  total_price: number;
  profit: number;
  margin_percent: number;
  unit_price: number;
  unit_cost_price: number;
  calculation_snapshot: Record<string, unknown>;
}

export interface PublicQuoteResponse {
  public_slug: string;
  studio_name: string;
  client_name: string;
  model_filename: string;
  status: OrderStatus;
  total_price: number;
  notes: string;
  created_at: string;
  calculation_snapshot: Record<string, unknown>;
  has_3d_model: boolean;
  model_preset_id: string | null;
  model_format: string | null;
  client_confirmed_at: string | null;
  client_comment: string | null;
}

export interface PublicQuoteConfirmRequest {
  client_comment?: string | null;
}

// --- orders ---
export interface OrderCreateRequest {
  client_name: string;
  client_contact?: string;
  model_filename?: string;
  notes?: string;
  model_preset_id?: string | null;
  calculation: QuoteCalculateRequest;
}

export interface OrderUpdateRequest {
  status?: OrderStatus;
  client_name?: string;
  client_contact?: string;
  model_filename?: string;
  notes?: string;
}

export interface OrderListParams {
  status?: OrderStatus;
  search?: string;
}

export interface OrderResponse {
  id: string;
  user_id: string;
  public_slug: string;
  client_name: string;
  client_contact: string;
  model_filename: string;
  status: OrderStatus;
  total_price: number;
  cost_price: number;
  profit: number;
  calculation_snapshot: Record<string, unknown>;
  notes: string;
  model_preset_id: string | null;
  model_format: string | null;
  has_3d_model: boolean;
  client_confirmed_at: string | null;
  client_comment: string | null;
  created_at: string;
  updated_at: string;
}

// --- analytics ---
export interface StatusBreakdownItem {
  status: OrderStatus;
  count: number;
  revenue: number;
  profit: number;
}

export interface MaterialUsageItem {
  material_type: string;
  total_weight_g: number;
  total_weight_kg: number;
  orders_count: number;
  total_material_cost: number;
}

export interface AnalyticsSummaryResponse {
  total_orders: number;
  active_orders: number;
  completed_orders: number;
  cancelled_orders: number;
  total_revenue: number;
  total_cost: number;
  total_profit: number;
  average_margin_percent: number;
  orders_by_status: StatusBreakdownItem[];
  material_usage: MaterialUsageItem[];
}

// --- public / health ---
export interface HealthV1Response {
  status: string;
  db: string;
  detail?: string;
}

export interface PublicStatsResponse {
  total_orders: number;
  total_printers: number;
  total_filaments: number;
  sample_quote_slug: string | null;
}
