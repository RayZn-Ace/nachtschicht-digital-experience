export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      account_deletions: {
        Row: {
          deleted_at: string
          id: string
          method: string
          reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          deleted_at?: string
          id?: string
          method?: string
          reason?: string | null
          user_id: string
        }
        Update: {
          deleted_at?: string
          id?: string
          method?: string
          reason?: string | null
          user_id?: string
        }
        Relationships: []
      }
      album_photos: {
        Row: {
          album_id: string
          created_at: string
          id: string
          image_url: string
          sort_order: number
          title: string | null
        }
        ComputedFields: never
        Insert: {
          album_id: string
          created_at?: string
          id?: string
          image_url: string
          sort_order?: number
          title?: string | null
        }
        Update: {
          album_id?: string
          created_at?: string
          id?: string
          image_url?: string
          sort_order?: number
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "album_photos_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
        ]
      }
      albums: {
        Row: {
          cover_url: string | null
          created_at: string
          id: string
          is_published: boolean
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cover_url?: string | null
          created_at?: string
          id?: string
          is_published?: boolean
          title: string
          updated_at?: string
        }
        Update: {
          cover_url?: string | null
          created_at?: string
          id?: string
          is_published?: boolean
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      cost_guard_alerts: {
        Row: {
          day: string
          first_at: string
          hits: number
          last_at: string
          notified_at: string | null
          scope: string
          service: string
        }
        ComputedFields: never
        Insert: {
          day: string
          first_at?: string
          hits?: number
          last_at?: string
          notified_at?: string | null
          scope: string
          service: string
        }
        Update: {
          day?: string
          first_at?: string
          hits?: number
          last_at?: string
          notified_at?: string | null
          scope?: string
          service?: string
        }
        Relationships: []
      }
      cost_guard_buckets: {
        Row: {
          bucket: string
          hits: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          hits?: number
          window_start?: string
        }
        Update: {
          bucket?: string
          hits?: number
          window_start?: string
        }
        Relationships: []
      }
      cost_guard_limits: {
        Row: {
          enabled: boolean
          key: string
          max_hits: number | null
          note: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          key: string
          max_hits?: number | null
          note?: string | null
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          key?: string
          max_hits?: number | null
          note?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      discount_codes: {
        Row: {
          code: string
          created_at: string
          discount_type: string
          discount_value: number
          event_id: string | null
          id: string
          is_active: boolean
          max_uses: number | null
          uses: number
          valid_from: string | null
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          discount_type?: string
          discount_value?: number
          event_id?: string | null
          id?: string
          is_active?: boolean
          max_uses?: number | null
          uses?: number
          valid_from?: string | null
          valid_until?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          discount_type?: string
          discount_value?: number
          event_id?: string | null
          id?: string
          is_active?: boolean
          max_uses?: number | null
          uses?: number
          valid_from?: string | null
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "discount_codes_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      drink_categories: {
        Row: {
          created_at: string
          icon: string
          id: string
          is_active: boolean
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      drinks: {
        Row: {
          category_id: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          price: number
          size: string | null
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          price?: number
          size?: string | null
          sort_order?: number
        }
        Update: {
          category_id?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          price?: number
          size?: string | null
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "drinks_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "drink_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      event_lounges: {
        Row: {
          created_at: string
          event_id: string
          id: string
          lounge_id: string
          min_spend_override: number | null
          price_note: string | null
          price_per_person_override: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          lounge_id: string
          min_spend_override?: number | null
          price_note?: string | null
          price_per_person_override?: number | null
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          lounge_id?: string
          min_spend_override?: number | null
          price_note?: string | null
          price_per_person_override?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "event_lounges_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_lounges_lounge_id_fkey"
            columns: ["lounge_id"]
            isOneToOne: false
            referencedRelation: "lounges"
            referencedColumns: ["id"]
          },
        ]
      }
      event_tag_assignments: {
        Row: {
          event_id: string
          id: string
          tag_id: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          id?: string
          tag_id: string
        }
        Update: {
          event_id?: string
          id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_tag_assignments_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_tag_assignments_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "event_tags"
            referencedColumns: ["id"]
          },
        ]
      }
      event_tags: {
        Row: {
          color: string
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      events: {
        Row: {
          areas: string | null
          created_at: string
          date: string
          description: string | null
          end_date: string | null
          end_time: string | null
          external_ticket_url: string | null
          fee_amount: number
          fee_enabled: boolean
          fee_mode: string
          fee_type: string
          genre: string | null
          has_abendkasse: boolean
          has_muttizettel: boolean
          id: string
          image_focus_x: number | null
          image_focus_y: number | null
          image_url: string | null
          insurance_amount: number
          insurance_enabled: boolean
          is_featured: boolean
          is_published: boolean | null
          newsletter_banner_url: string | null
          subtitle: string | null
          ticket_price: number | null
          ticket_quantity: number | null
          tickets_sold: number | null
          time: string | null
          title: string
          updated_at: string
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          areas?: string | null
          created_at?: string
          date: string
          description?: string | null
          end_date?: string | null
          end_time?: string | null
          external_ticket_url?: string | null
          fee_amount?: number
          fee_enabled?: boolean
          fee_mode?: string
          fee_type?: string
          genre?: string | null
          has_abendkasse?: boolean
          has_muttizettel?: boolean
          id?: string
          image_focus_x?: number | null
          image_focus_y?: number | null
          image_url?: string | null
          insurance_amount?: number
          insurance_enabled?: boolean
          is_featured?: boolean
          is_published?: boolean | null
          newsletter_banner_url?: string | null
          subtitle?: string | null
          ticket_price?: number | null
          ticket_quantity?: number | null
          tickets_sold?: number | null
          time?: string | null
          title: string
          updated_at?: string
          vat_rate?: number
        }
        Update: {
          areas?: string | null
          created_at?: string
          date?: string
          description?: string | null
          end_date?: string | null
          end_time?: string | null
          external_ticket_url?: string | null
          fee_amount?: number
          fee_enabled?: boolean
          fee_mode?: string
          fee_type?: string
          genre?: string | null
          has_abendkasse?: boolean
          has_muttizettel?: boolean
          id?: string
          image_focus_x?: number | null
          image_focus_y?: number | null
          image_url?: string | null
          insurance_amount?: number
          insurance_enabled?: boolean
          is_featured?: boolean
          is_published?: boolean | null
          newsletter_banner_url?: string | null
          subtitle?: string | null
          ticket_price?: number | null
          ticket_quantity?: number | null
          tickets_sold?: number | null
          time?: string | null
          title?: string
          updated_at?: string
          vat_rate?: number
        }
        Relationships: []
      }
      genres: {
        Row: {
          created_at: string
          id: string
          is_default: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
        }
        Relationships: []
      }
      holiday_specials: {
        Row: {
          created_at: string
          date_label: string
          hours: string
          id: string
          is_active: boolean
          note_de: string | null
          note_en: string | null
          sort_order: number
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date_label?: string
          hours?: string
          id?: string
          is_active?: boolean
          note_de?: string | null
          note_en?: string | null
          sort_order?: number
          title: string
        }
        Update: {
          created_at?: string
          date_label?: string
          hours?: string
          id?: string
          is_active?: boolean
          note_de?: string | null
          note_en?: string | null
          sort_order?: number
          title?: string
        }
        Relationships: []
      }
      invoice_config: {
        Row: {
          bank_bic: string | null
          bank_iban: string | null
          bank_name: string | null
          company_address: string
          company_city: string
          company_country: string
          company_name: string
          company_zip: string
          email: string | null
          footer_text: string | null
          id: string
          invoice_prefix: string
          logo_url: string | null
          next_invoice_number: number
          phone: string | null
          tax_id: string | null
          updated_at: string
          vat_id: string | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          bank_bic?: string | null
          bank_iban?: string | null
          bank_name?: string | null
          company_address?: string
          company_city?: string
          company_country?: string
          company_name?: string
          company_zip?: string
          email?: string | null
          footer_text?: string | null
          id?: string
          invoice_prefix?: string
          logo_url?: string | null
          next_invoice_number?: number
          phone?: string | null
          tax_id?: string | null
          updated_at?: string
          vat_id?: string | null
          website?: string | null
        }
        Update: {
          bank_bic?: string | null
          bank_iban?: string | null
          bank_name?: string | null
          company_address?: string
          company_city?: string
          company_country?: string
          company_name?: string
          company_zip?: string
          email?: string | null
          footer_text?: string | null
          id?: string
          invoice_prefix?: string
          logo_url?: string | null
          next_invoice_number?: number
          phone?: string | null
          tax_id?: string | null
          updated_at?: string
          vat_id?: string | null
          website?: string | null
        }
        Relationships: []
      }
      invoice_line_items: {
        Row: {
          created_at: string
          description: string
          id: string
          invoice_id: string
          line_total: number
          quantity: number
          sort_order: number
          unit_price: number
          vat_amount: number
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          id?: string
          invoice_id: string
          line_total?: number
          quantity?: number
          sort_order?: number
          unit_price?: number
          vat_amount?: number
          vat_rate?: number
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          invoice_id?: string
          line_total?: number
          quantity?: number
          sort_order?: number
          unit_price?: number
          vat_amount?: number
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoice_line_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          buyer_address: string | null
          buyer_email: string
          buyer_name: string
          cancellation_invoice_id: string | null
          cancelled_at: string | null
          created_at: string
          currency: string
          event_id: string | null
          id: string
          invoice_number: string
          issued_at: string | null
          notes: string | null
          paid_at: string | null
          seller_address: string
          seller_name: string
          seller_tax_id: string | null
          seller_vat_id: string | null
          status: string
          subtotal: number
          ticket_id: string | null
          total: number
          updated_at: string
          vat_amount: number
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          buyer_address?: string | null
          buyer_email: string
          buyer_name: string
          cancellation_invoice_id?: string | null
          cancelled_at?: string | null
          created_at?: string
          currency?: string
          event_id?: string | null
          id?: string
          invoice_number: string
          issued_at?: string | null
          notes?: string | null
          paid_at?: string | null
          seller_address: string
          seller_name: string
          seller_tax_id?: string | null
          seller_vat_id?: string | null
          status?: string
          subtotal?: number
          ticket_id?: string | null
          total?: number
          updated_at?: string
          vat_amount?: number
          vat_rate?: number
        }
        Update: {
          buyer_address?: string | null
          buyer_email?: string
          buyer_name?: string
          cancellation_invoice_id?: string | null
          cancelled_at?: string | null
          created_at?: string
          currency?: string
          event_id?: string | null
          id?: string
          invoice_number?: string
          issued_at?: string | null
          notes?: string | null
          paid_at?: string | null
          seller_address?: string
          seller_name?: string
          seller_tax_id?: string | null
          seller_vat_id?: string | null
          status?: string
          subtotal?: number
          ticket_id?: string | null
          total?: number
          updated_at?: string
          vat_amount?: number
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoices_cancellation_invoice_id_fkey"
            columns: ["cancellation_invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      job_applications: {
        Row: {
          admin_notes: string | null
          age: number
          created_at: string
          email: string
          first_name: string
          id: string
          last_name: string
          message: string | null
          phone: string
          photo_url: string | null
          positions: string[]
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          age: number
          created_at?: string
          email: string
          first_name: string
          id?: string
          last_name: string
          message?: string | null
          phone: string
          photo_url?: string | null
          positions?: string[]
          status?: string
          updated_at?: string
        }
        Update: {
          admin_notes?: string | null
          age?: number
          created_at?: string
          email?: string
          first_name?: string
          id?: string
          last_name?: string
          message?: string | null
          phone?: string
          photo_url?: string | null
          positions?: string[]
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      lost_and_found: {
        Row: {
          admin_notes: string | null
          category: string
          created_at: string
          description: string | null
          email: string
          event_date: string
          first_name: string
          id: string
          last_name: string
          phone: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          category: string
          created_at?: string
          description?: string | null
          email: string
          event_date: string
          first_name: string
          id?: string
          last_name: string
          phone: string
          status?: string
          updated_at?: string
        }
        Update: {
          admin_notes?: string | null
          category?: string
          created_at?: string
          description?: string | null
          email?: string
          event_date?: string
          first_name?: string
          id?: string
          last_name?: string
          phone?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      lounge_bookings: {
        Row: {
          agreed_terms: boolean
          arrival_time: string | null
          booking_type: string
          created_at: string
          deposit_amount: number
          deposit_paid: boolean
          event_id: string
          guest_count: number
          id: string
          lounge_id: string
          message: string | null
          notes: string | null
          status: string
          user_email: string
          user_id: string | null
          user_name: string
          user_phone: string | null
        }
        ComputedFields: never
        Insert: {
          agreed_terms?: boolean
          arrival_time?: string | null
          booking_type?: string
          created_at?: string
          deposit_amount?: number
          deposit_paid?: boolean
          event_id: string
          guest_count?: number
          id?: string
          lounge_id: string
          message?: string | null
          notes?: string | null
          status?: string
          user_email: string
          user_id?: string | null
          user_name: string
          user_phone?: string | null
        }
        Update: {
          agreed_terms?: boolean
          arrival_time?: string | null
          booking_type?: string
          created_at?: string
          deposit_amount?: number
          deposit_paid?: boolean
          event_id?: string
          guest_count?: number
          id?: string
          lounge_id?: string
          message?: string | null
          notes?: string | null
          status?: string
          user_email?: string
          user_id?: string | null
          user_name?: string
          user_phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lounge_bookings_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lounge_bookings_lounge_id_fkey"
            columns: ["lounge_id"]
            isOneToOne: false
            referencedRelation: "lounges"
            referencedColumns: ["id"]
          },
        ]
      }
      lounges: {
        Row: {
          area_id: string
          capacity: number
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          is_active: boolean
          min_spend: number
          name: string
          price_per_person: number
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          area_id?: string
          capacity?: number
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          min_spend?: number
          name: string
          price_per_person?: number
          sort_order?: number
        }
        Update: {
          area_id?: string
          capacity?: number
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          min_spend?: number
          name?: string
          price_per_person?: number
          sort_order?: number
        }
        Relationships: []
      }
      newsletter_categories: {
        Row: {
          color: string
          created_at: string
          description: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          description?: string | null
          id?: string
          name: string
        }
        Update: {
          color?: string
          created_at?: string
          description?: string | null
          id?: string
          name?: string
        }
        Relationships: []
      }
      newsletter_list_members: {
        Row: {
          created_at: string
          id: string
          list_id: string
          subscriber_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          list_id: string
          subscriber_id: string
        }
        Update: {
          created_at?: string
          id?: string
          list_id?: string
          subscriber_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_list_members_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "newsletter_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_list_members_subscriber_id_fkey"
            columns: ["subscriber_id"]
            isOneToOne: false
            referencedRelation: "newsletter_subscribers"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_lists: {
        Row: {
          color: string | null
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          color?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      newsletter_sends: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          newsletter_id: string
          sent_at: string | null
          status: string
          subscriber_email: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          newsletter_id: string
          sent_at?: string | null
          status?: string
          subscriber_email: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          newsletter_id?: string
          sent_at?: string | null
          status?: string
          subscriber_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_sends_newsletter_id_fkey"
            columns: ["newsletter_id"]
            isOneToOne: false
            referencedRelation: "newsletters"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_subscriber_categories: {
        Row: {
          category_id: string
          created_at: string
          id: string
          subscriber_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          id?: string
          subscriber_id: string
        }
        Update: {
          category_id?: string
          created_at?: string
          id?: string
          subscriber_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_subscriber_categories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "event_tags"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_subscriber_categories_subscriber_id_fkey"
            columns: ["subscriber_id"]
            isOneToOne: false
            referencedRelation: "newsletter_subscribers"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_subscribers: {
        Row: {
          email: string
          id: string
          is_active: boolean
          name: string | null
          subscribed_at: string
        }
        ComputedFields: never
        Insert: {
          email: string
          id?: string
          is_active?: boolean
          name?: string | null
          subscribed_at?: string
        }
        Update: {
          email?: string
          id?: string
          is_active?: boolean
          name?: string | null
          subscribed_at?: string
        }
        Relationships: []
      }
      newsletters: {
        Row: {
          body_html: string
          body_json: Json | null
          created_at: string
          id: string
          preview_text: string | null
          sent_at: string | null
          status: string
          subject: string
          total_failed: number | null
          total_recipients: number | null
          total_sent: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body_html?: string
          body_json?: Json | null
          created_at?: string
          id?: string
          preview_text?: string | null
          sent_at?: string | null
          status?: string
          subject: string
          total_failed?: number | null
          total_recipients?: number | null
          total_sent?: number | null
          updated_at?: string
        }
        Update: {
          body_html?: string
          body_json?: Json | null
          created_at?: string
          id?: string
          preview_text?: string | null
          sent_at?: string | null
          status?: string
          subject?: string
          total_failed?: number | null
          total_recipients?: number | null
          total_sent?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      parking_requests: {
        Row: {
          case_key: string
          case_number: string
          created_at: string
          decision: string
          decision_reasons: string[]
          duration_minutes: number | null
          email: string
          entry_at: string
          exit_at: string
          exit_source: string
          file_mime: string | null
          file_path: string | null
          file_size: number | null
          first_name: string
          guest_confirmed: boolean
          guest_note: string | null
          id: string
          last_name: string
          license_plate: string
          location_confirmed: boolean
          location_label: string
          mail_attempts: number
          mail_claimed_at: string | null
          mail_error: string | null
          mail_key_gen: number
          mail_key_started_at: string | null
          mail_provider_id: string | null
          mail_sent_at: string | null
          mail_status: string
          phone: string | null
          plate_country: string
          violation_at: string | null
          visit_date: string
        }
        ComputedFields: never
        Insert: {
          case_key: string
          case_number: string
          created_at?: string
          decision: string
          decision_reasons?: string[]
          duration_minutes?: number | null
          email: string
          entry_at: string
          exit_at: string
          exit_source: string
          file_mime?: string | null
          file_path?: string | null
          file_size?: number | null
          first_name: string
          guest_confirmed: boolean
          guest_note?: string | null
          id?: string
          last_name: string
          license_plate: string
          location_confirmed: boolean
          location_label: string
          mail_attempts?: number
          mail_claimed_at?: string | null
          mail_error?: string | null
          mail_key_gen?: number
          mail_key_started_at?: string | null
          mail_provider_id?: string | null
          mail_sent_at?: string | null
          mail_status: string
          phone?: string | null
          plate_country?: string
          violation_at?: string | null
          visit_date: string
        }
        Update: {
          case_key?: string
          case_number?: string
          created_at?: string
          decision?: string
          decision_reasons?: string[]
          duration_minutes?: number | null
          email?: string
          entry_at?: string
          exit_at?: string
          exit_source?: string
          file_mime?: string | null
          file_path?: string | null
          file_size?: number | null
          first_name?: string
          guest_confirmed?: boolean
          guest_note?: string | null
          id?: string
          last_name?: string
          license_plate?: string
          location_confirmed?: boolean
          location_label?: string
          mail_attempts?: number
          mail_claimed_at?: string | null
          mail_error?: string | null
          mail_key_gen?: number
          mail_key_started_at?: string | null
          mail_provider_id?: string | null
          mail_sent_at?: string | null
          mail_status?: string
          phone?: string | null
          plate_country?: string
          violation_at?: string | null
          visit_date?: string
        }
        Relationships: []
      }
      permissions: {
        Row: {
          created_at: string
          group_name: string
          id: string
          key: string
          label: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_name?: string
          id?: string
          key: string
          label: string
        }
        Update: {
          created_at?: string
          group_name?: string
          id?: string
          key?: string
          label?: string
        }
        Relationships: []
      }
      photo_reports: {
        Row: {
          admin_notes: string | null
          album_id: string
          created_at: string
          detail_text: string | null
          id: string
          photo_id: string
          reason: string
          status: string
          updated_at: string
          user_id: string | null
          verification_photo_url: string | null
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          album_id: string
          created_at?: string
          detail_text?: string | null
          id?: string
          photo_id: string
          reason: string
          status?: string
          updated_at?: string
          user_id?: string | null
          verification_photo_url?: string | null
        }
        Update: {
          admin_notes?: string | null
          album_id?: string
          created_at?: string
          detail_text?: string | null
          id?: string
          photo_id?: string
          reason?: string
          status?: string
          updated_at?: string
          user_id?: string | null
          verification_photo_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "photo_reports_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "photo_reports_photo_id_fkey"
            columns: ["photo_id"]
            isOneToOne: false
            referencedRelation: "album_photos"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          birthday: string | null
          created_at: string
          deleted_at: string | null
          display_name: string | null
          email: string | null
          first_name: string | null
          gdpr_agb_consent_at: string | null
          gdpr_consent_at: string | null
          id: string
          is_deleted: boolean
          last_name: string | null
          salutation: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          birthday?: string | null
          created_at?: string
          deleted_at?: string | null
          display_name?: string | null
          email?: string | null
          first_name?: string | null
          gdpr_agb_consent_at?: string | null
          gdpr_consent_at?: string | null
          id?: string
          is_deleted?: boolean
          last_name?: string | null
          salutation?: string | null
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          birthday?: string | null
          created_at?: string
          deleted_at?: string | null
          display_name?: string | null
          email?: string | null
          first_name?: string | null
          gdpr_agb_consent_at?: string | null
          gdpr_consent_at?: string | null
          id?: string
          is_deleted?: boolean
          last_name?: string | null
          salutation?: string | null
          user_id?: string
        }
        Relationships: []
      }
      reservations: {
        Row: {
          created_at: string
          date: string
          email: string
          guest_count: number
          id: string
          lounge_type: string
          message: string | null
          name: string
          phone: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date: string
          email: string
          guest_count?: number
          id?: string
          lounge_type: string
          message?: string | null
          name: string
          phone?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          date?: string
          email?: string
          guest_count?: number
          id?: string
          lounge_type?: string
          message?: string | null
          name?: string
          phone?: string | null
          status?: string
        }
        Relationships: []
      }
      role_permissions: {
        Row: {
          created_at: string
          id: string
          permission_id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          permission_id: string
          role: string
        }
        Update: {
          created_at?: string
          id?: string
          permission_id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
        ]
      }
      roles: {
        Row: {
          color: string
          created_at: string
          description: string | null
          id: string
          is_system: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          description?: string | null
          id?: string
          is_system?: boolean
          name: string
        }
        Update: {
          color?: string
          created_at?: string
          description?: string | null
          id?: string
          is_system?: boolean
          name?: string
        }
        Relationships: []
      }
      site_settings: {
        Row: {
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      ticket_payments: {
        Row: {
          created_at: string
          mollie_payment_id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          mollie_payment_id: string
          ticket_id: string
        }
        Update: {
          created_at?: string
          mollie_payment_id?: string
          ticket_id?: string
        }
        Relationships: []
      }
      ticket_refunds: {
        Row: {
          amount: number
          created_at: string
          currency: string
          error_message: string | null
          id: string
          idempotency_key: string
          mollie_payment_id: string
          mollie_refund_id: string | null
          requested_by: string
          status: string
          ticket_ids: string[]
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          currency?: string
          error_message?: string | null
          id?: string
          idempotency_key: string
          mollie_payment_id: string
          mollie_refund_id?: string | null
          requested_by: string
          status: string
          ticket_ids: string[]
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          error_message?: string | null
          id?: string
          idempotency_key?: string
          mollie_payment_id?: string
          mollie_refund_id?: string | null
          requested_by?: string
          status?: string
          ticket_ids?: string[]
        }
        Relationships: []
      }
      ticket_types: {
        Row: {
          created_at: string
          description: string | null
          event_id: string
          fee_amount_override: number | null
          fee_mode_override: string | null
          fee_override_enabled: boolean
          id: string
          is_active: boolean
          is_public: boolean
          name: string
          price: number
          quantity: number
          sale_end: string | null
          sale_start: string | null
          sold: number
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          event_id: string
          fee_amount_override?: number | null
          fee_mode_override?: string | null
          fee_override_enabled?: boolean
          id?: string
          is_active?: boolean
          is_public?: boolean
          name: string
          price?: number
          quantity?: number
          sale_end?: string | null
          sale_start?: string | null
          sold?: number
          sort_order?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          event_id?: string
          fee_amount_override?: number | null
          fee_mode_override?: string | null
          fee_override_enabled?: boolean
          id?: string
          is_active?: boolean
          is_public?: boolean
          name?: string
          price?: number
          quantity?: number
          sale_end?: string | null
          sale_start?: string | null
          sold?: number
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "ticket_types_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      tickets: {
        Row: {
          billing_city: string | null
          billing_country: string | null
          billing_name: string | null
          billing_street: string | null
          billing_zip: string | null
          buyer_email: string
          buyer_name: string | null
          buyer_phone: string | null
          checked_in: boolean
          checked_in_at: string | null
          created_at: string
          discount_code_id: string | null
          event_id: string
          fee_amount: number
          hold_conflict_at: string | null
          hold_conflict_count: number
          hold_conflict_last_at: string | null
          hold_expires_at: string | null
          id: string
          qr_code: string | null
          quantity: number
          status: string
          ticket_type_id: string | null
          total_price: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          billing_city?: string | null
          billing_country?: string | null
          billing_name?: string | null
          billing_street?: string | null
          billing_zip?: string | null
          buyer_email: string
          buyer_name?: string | null
          buyer_phone?: string | null
          checked_in?: boolean
          checked_in_at?: string | null
          created_at?: string
          discount_code_id?: string | null
          event_id: string
          fee_amount?: number
          hold_conflict_at?: string | null
          hold_conflict_count?: number
          hold_conflict_last_at?: string | null
          hold_expires_at?: string | null
          id?: string
          qr_code?: string | null
          quantity?: number
          status?: string
          ticket_type_id?: string | null
          total_price?: number
          user_id?: string | null
        }
        Update: {
          billing_city?: string | null
          billing_country?: string | null
          billing_name?: string | null
          billing_street?: string | null
          billing_zip?: string | null
          buyer_email?: string
          buyer_name?: string | null
          buyer_phone?: string | null
          checked_in?: boolean
          checked_in_at?: string | null
          created_at?: string
          discount_code_id?: string | null
          event_id?: string
          fee_amount?: number
          hold_conflict_at?: string | null
          hold_conflict_count?: number
          hold_conflict_last_at?: string | null
          hold_expires_at?: string | null
          id?: string
          qr_code?: string | null
          quantity?: number
          status?: string
          ticket_type_id?: string | null
          total_price?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tickets_discount_code_id_fkey"
            columns: ["discount_code_id"]
            isOneToOne: false
            referencedRelation: "discount_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_ticket_type_id_fkey"
            columns: ["ticket_type_id"]
            isOneToOne: false
            referencedRelation: "ticket_types"
            referencedColumns: ["id"]
          },
        ]
      }
      tracking_config: {
        Row: {
          consent_active: boolean
          consent_defaults: Json | null
          consent_mode_v2: boolean
          debug_mode: boolean
          ga4_active: boolean
          ga4_api_secret: string | null
          ga4_measurement_id: string | null
          google_ads_active: boolean
          google_ads_conversion_id: string | null
          google_ads_conversion_labels: Json | null
          google_enhanced_conversions: boolean
          google_server_backup: boolean
          gtm_active: boolean
          gtm_container_id: string | null
          id: string
          linkedin_access_token: string | null
          linkedin_capi_active: boolean
          linkedin_insight_active: boolean
          linkedin_partner_id: string | null
          meta_access_token: string | null
          meta_advanced_matching: boolean
          meta_capi_active: boolean
          meta_dataset_id: string | null
          meta_pixel_active: boolean
          meta_pixel_id: string | null
          meta_test_event_code: string | null
          pinterest_access_token: string | null
          pinterest_capi_active: boolean
          pinterest_tag_active: boolean
          pinterest_tag_id: string | null
          snapchat_access_token: string | null
          snapchat_capi_active: boolean
          snapchat_pixel_active: boolean
          snapchat_pixel_id: string | null
          tiktok_access_token: string | null
          tiktok_events_api_active: boolean
          tiktok_pixel_active: boolean
          tiktok_pixel_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          consent_active?: boolean
          consent_defaults?: Json | null
          consent_mode_v2?: boolean
          debug_mode?: boolean
          ga4_active?: boolean
          ga4_api_secret?: string | null
          ga4_measurement_id?: string | null
          google_ads_active?: boolean
          google_ads_conversion_id?: string | null
          google_ads_conversion_labels?: Json | null
          google_enhanced_conversions?: boolean
          google_server_backup?: boolean
          gtm_active?: boolean
          gtm_container_id?: string | null
          id?: string
          linkedin_access_token?: string | null
          linkedin_capi_active?: boolean
          linkedin_insight_active?: boolean
          linkedin_partner_id?: string | null
          meta_access_token?: string | null
          meta_advanced_matching?: boolean
          meta_capi_active?: boolean
          meta_dataset_id?: string | null
          meta_pixel_active?: boolean
          meta_pixel_id?: string | null
          meta_test_event_code?: string | null
          pinterest_access_token?: string | null
          pinterest_capi_active?: boolean
          pinterest_tag_active?: boolean
          pinterest_tag_id?: string | null
          snapchat_access_token?: string | null
          snapchat_capi_active?: boolean
          snapchat_pixel_active?: boolean
          snapchat_pixel_id?: string | null
          tiktok_access_token?: string | null
          tiktok_events_api_active?: boolean
          tiktok_pixel_active?: boolean
          tiktok_pixel_id?: string | null
          updated_at?: string
        }
        Update: {
          consent_active?: boolean
          consent_defaults?: Json | null
          consent_mode_v2?: boolean
          debug_mode?: boolean
          ga4_active?: boolean
          ga4_api_secret?: string | null
          ga4_measurement_id?: string | null
          google_ads_active?: boolean
          google_ads_conversion_id?: string | null
          google_ads_conversion_labels?: Json | null
          google_enhanced_conversions?: boolean
          google_server_backup?: boolean
          gtm_active?: boolean
          gtm_container_id?: string | null
          id?: string
          linkedin_access_token?: string | null
          linkedin_capi_active?: boolean
          linkedin_insight_active?: boolean
          linkedin_partner_id?: string | null
          meta_access_token?: string | null
          meta_advanced_matching?: boolean
          meta_capi_active?: boolean
          meta_dataset_id?: string | null
          meta_pixel_active?: boolean
          meta_pixel_id?: string | null
          meta_test_event_code?: string | null
          pinterest_access_token?: string | null
          pinterest_capi_active?: boolean
          pinterest_tag_active?: boolean
          pinterest_tag_id?: string | null
          snapchat_access_token?: string | null
          snapchat_capi_active?: boolean
          snapchat_pixel_active?: boolean
          snapchat_pixel_id?: string | null
          tiktok_access_token?: string | null
          tiktok_events_api_active?: boolean
          tiktok_pixel_active?: boolean
          tiktok_pixel_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      tracking_events: {
        Row: {
          created_at: string
          error_message: string | null
          event_id: string
          event_name: string
          id: string
          payload: NonNullable<Json>
          platforms: NonNullable<Json>
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          event_id: string
          event_name: string
          id?: string
          payload?: NonNullable<Json>
          platforms?: NonNullable<Json>
          status?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          error_message?: string | null
          event_id?: string
          event_name?: string
          id?: string
          payload?: NonNullable<Json>
          platforms?: NonNullable<Json>
          status?: string
          user_id?: string | null
        }
        Relationships: []
      }
      u18_forms: {
        Row: {
          accept_newsletter: boolean
          access_token_hash: string | null
          created_at: string
          email: string
          email_send_count: number
          event_date: string | null
          event_id: string | null
          event_title: string
          has_signature: boolean
          has_supervisor_signature: boolean
          id: string
          minor_address: string
          minor_birthday: string
          minor_city: string | null
          minor_country: string
          minor_name: string
          minor_phone: string
          minor_zip: string | null
          parent_address: string
          parent_birthday: string
          parent_city: string | null
          parent_country: string
          parent_name: string
          parent_phone: string
          parent_signature: string | null
          parent_zip: string | null
          supervisor_address: string | null
          supervisor_birthday: string | null
          supervisor_city: string | null
          supervisor_country: string | null
          supervisor_email: string | null
          supervisor_name: string | null
          supervisor_phone: string | null
          supervisor_signature: string | null
          supervisor_zip: string | null
        }
        ComputedFields: never
        Insert: {
          accept_newsletter?: boolean
          access_token_hash?: string | null
          created_at?: string
          email: string
          email_send_count?: number
          event_date?: string | null
          event_id?: string | null
          event_title: string
          has_signature?: boolean
          has_supervisor_signature?: boolean
          id?: string
          minor_address: string
          minor_birthday: string
          minor_city?: string | null
          minor_country?: string
          minor_name: string
          minor_phone: string
          minor_zip?: string | null
          parent_address: string
          parent_birthday: string
          parent_city?: string | null
          parent_country?: string
          parent_name: string
          parent_phone: string
          parent_signature?: string | null
          parent_zip?: string | null
          supervisor_address?: string | null
          supervisor_birthday?: string | null
          supervisor_city?: string | null
          supervisor_country?: string | null
          supervisor_email?: string | null
          supervisor_name?: string | null
          supervisor_phone?: string | null
          supervisor_signature?: string | null
          supervisor_zip?: string | null
        }
        Update: {
          accept_newsletter?: boolean
          access_token_hash?: string | null
          created_at?: string
          email?: string
          email_send_count?: number
          event_date?: string | null
          event_id?: string | null
          event_title?: string
          has_signature?: boolean
          has_supervisor_signature?: boolean
          id?: string
          minor_address?: string
          minor_birthday?: string
          minor_city?: string | null
          minor_country?: string
          minor_name?: string
          minor_phone?: string
          minor_zip?: string | null
          parent_address?: string
          parent_birthday?: string
          parent_city?: string | null
          parent_country?: string
          parent_name?: string
          parent_phone?: string
          parent_signature?: string | null
          parent_zip?: string | null
          supervisor_address?: string | null
          supervisor_birthday?: string | null
          supervisor_city?: string | null
          supervisor_country?: string | null
          supervisor_email?: string | null
          supervisor_name?: string | null
          supervisor_phone?: string | null
          supervisor_signature?: string | null
          supervisor_zip?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "u18_forms_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      u18_rate_buckets: {
        Row: {
          bucket: string
          hits: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          hits?: number
          window_start?: string
        }
        Update: {
          bucket?: string
          hits?: number
          window_start?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role?: string
          user_id: string
        }
        Update: {
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_parking_mail: {
        Args: { p_id: string; p_resend: boolean }
        Returns: {
          case_key: string
          case_number: string
          created_at: string
          decision: string
          decision_reasons: string[]
          duration_minutes: number | null
          email: string
          entry_at: string
          exit_at: string
          exit_source: string
          file_mime: string | null
          file_path: string | null
          file_size: number | null
          first_name: string
          guest_confirmed: boolean
          guest_note: string | null
          id: string
          last_name: string
          license_plate: string
          location_confirmed: boolean
          location_label: string
          mail_attempts: number
          mail_claimed_at: string | null
          mail_error: string | null
          mail_key_gen: number
          mail_key_started_at: string | null
          mail_provider_id: string | null
          mail_sent_at: string | null
          mail_status: string
          phone: string | null
          plate_country: string
          violation_at: string | null
          visit_date: string
        }[]
        SetofOptions: {
          from: "*"
          to: "parking_requests"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_u18_email_send: {
        Args: { p_id: string; p_max: number }
        Returns: boolean
      }
      confirm_ticket_hold: { Args: { p_ids: string[] }; Returns: string }
      cost_guard_hash: { Args: { p: string }; Returns: string }
      cost_guard_request_origin: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      cost_guard_request_role: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      cost_guard_storage_slot: { Args: { p_kind: string }; Returns: boolean }
      cost_guard_take: {
        Args: { p_service: string; p_slots: Json }
        Returns: Json
      }
      generate_invoice_number: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_lounge_availability: {
        Args: { p_event_id?: string }
        Returns: {
          booking_type: string
          event_id: string
          lounge_id: string
          status: string
        }[]
      }
      get_purchased_tickets: {
        Args: { p_ids: string[] }
        Returns: {
          id: string
          qr_code: string
          status: string
        }[]
      }
      get_ticket_availability: { Args: { p_event_id: string }; Returns: Json }
      get_tracking_config_public: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      has_role: { Args: { _role: string; _user_id: string }; Returns: boolean }
      reserve_ticket_hold: {
        Args: { p_event_id: string; p_rows: Json; p_status: string }
        Returns: Json
      }
      shorten_scarce_ticket_holds: {
        Args: { p_event_id: string }
        Returns: undefined
      }
      submit_parking_request: {
        Args: { p_email_key: string; p_ip_key: string; p_row: Json }
        Returns: Json
      }
      submit_u18_form: {
        Args: {
          p_email_key: string
          p_ip_key: string
          p_row: Json
          p_token_hash: string
        }
        Returns: string
      }
      ticket_level_taken: {
        Args: { p_event_id: string; p_now: string; p_type_id: string }
        Returns: number
      }
      u18_take_slot: {
        Args: { p_bucket: string; p_limit: number }
        Returns: boolean
      }
      validate_discount_code: {
        Args: { p_code: string; p_event_id: string }
        Returns: {
          code: string
          discount_type: string
          discount_value: number
          id: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
