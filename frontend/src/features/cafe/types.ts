export type OrderStatus = "placed" | "preparing" | "ready" | "delivered" | "cancelled";
export type OrderPaymentMethod = "online" | "pay_at_table";
export type OrderPaymentStatus = "unpaid" | "pending" | "paid" | "failed";
export type DiscountType = "percent" | "fixed_toman";
export type WaiterCallReason = "staff" | "water_napkin" | "card_reader";
export type FeedbackRating = "great" | "okay" | "poor";

export interface CafeSiteConfig {
  site_name: string;
  tagline: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  working_hours: string | null;
  logo_url: string | null;
  social_links: Record<string, string>;
  extra: {
    wifi_ssid?: string;
    wifi_password?: string;
    latitude?: string;
    longitude?: string;
    map_url?: string;
    roast_origin?: string;
    amenities?: string[];
    [key: string]: unknown;
  };
}

export interface CafeSettingsOut {
  is_accepting_orders: boolean;
  opening_time: string | null;
  closing_time: string | null;
  closed_message: string;
  can_order_now: boolean;
  status_reason: string | null;
}

export interface CategoryOut {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

export interface MenuItemOut {
  id: string;
  category_id: string;
  name: string;
  description: string | null;
  price_toman: number;
  image_url: string | null;
  badge: string | null;
  is_featured: boolean;
  is_available: boolean;
  is_active: boolean;
  sort_order: number;
  created_at: string;
}

export interface PublicCategoryWithItemsOut {
  category: CategoryOut;
  items: MenuItemOut[];
}

export interface PublicTableInfoOut {
  id: string;
  name: string;
  code: string;
  qr_token?: string | null;
}

export interface PublicMenuBundleOut {
  table: PublicTableInfoOut | null;
  can_order_now: boolean;
  closed_reason: string | null;
  opening_time: string | null;
  closing_time: string | null;
  featured_items: MenuItemOut[];
  categories: PublicCategoryWithItemsOut[];
}

export interface TableOut {
  id: string;
  name: string;
  code: string;
  qr_token: string;
  qr_target_url: string;
  is_active: boolean;
  created_at: string;
}

export interface DiscountOut {
  id: string;
  code: string;
  discount_type: DiscountType;
  value: number;
  min_order_toman: number;
  max_discount_toman: number | null;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
}

export interface DiscountValidateOut {
  valid: boolean;
  code: string;
  discount_toman: number;
  final_total_toman: number;
  message: string;
}

export interface OrderItemOut {
  id: string;
  menu_item_id: string | null;
  item_name_snapshot: string;
  unit_price_toman: number;
  quantity: number;
  line_total_toman: number;
}

export interface OrderOut {
  id: string;
  order_number: string;
  reorder_token: string | null;
  table_id: string;
  table_name_snapshot: string;
  user_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  status: OrderStatus;
  payment_method: OrderPaymentMethod;
  payment_status: OrderPaymentStatus;
  payment_authority: string | null;
  payment_url: string | null;
  subtotal_toman: number;
  discount_code: string | null;
  discount_toman: number;
  total_toman: number;
  reordered_from_id: string | null;
  estimated_prep_minutes: number | null;
  has_feedback: boolean;
  items: OrderItemOut[];
  created_at: string;
  updated_at: string;
}

export interface WaiterCallOut {
  id: string;
  table_id: string;
  table_name_snapshot: string;
  reason: WaiterCallReason;
  acknowledged: boolean;
  created_at: string;
}

export interface LoyaltyStatusOut {
  phone: string;
  stamps_count: number;
  stamps_target: number;
  available_rewards: number;
  reward_value_toman: number;
  total_paid_orders: number;
}

export interface OrderFeedbackOut {
  id: string;
  order_id: string;
  table_name_snapshot: string;
  order_number_snapshot: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  rating: FeedbackRating;
  comment: string | null;
  resolved: boolean;
  created_at: string;
}

export interface TopSellingItemOut {
  menu_item_id: string | null;
  name: string;
  quantity_sold: number;
  revenue_toman: number;
}

export interface CafeSalesSummaryOut {
  days: number;
  total_orders: number;
  paid_orders: number;
  cancelled_orders: number;
  active_queue_orders: number;
  active_tables_count: number;
  gross_revenue_toman: number;
  online_revenue_toman: number;
  pay_at_table_revenue_toman: number;
  total_discount_given_toman: number;
  top_selling_items: TopSellingItemOut[];
}
