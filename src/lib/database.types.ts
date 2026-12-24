
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "account_details": {
                  Row: {
                    "birth_date": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "birth_date": string,"created_at"?: string,"user_id": string
                  }
                  Update: {
                    "birth_date"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"blocks": {
                  Row: {
                    "blocked_id": string,"blocker_id": string,"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_id": string,"blocker_id": string,"created_at"?: string
                  }
                  Update: {
                    "blocked_id"?: string,"blocker_id"?: string,"created_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "blocks_blocked_id_fkey"
      columns: ["blocked_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blocks_blocker_id_fkey"
      columns: ["blocker_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"chat_filters": {
                  Row: {
                    "block_links": boolean,"use_builtin_list": boolean,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "block_links"?: boolean,"use_builtin_list"?: boolean,"user_id"?: string
                  }
                  Update: {
                    "block_links"?: boolean,"use_builtin_list"?: boolean,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "chat_filters_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"chat_messages": {
                  Row: {
                    "created_at": string,"id": number,"stream_id": string,"text": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: never,"stream_id": string,"text": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: never,"stream_id"?: string,"text"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "chat_messages_stream_id_fkey"
      columns: ["stream_id"]
isOneToOne: false
      referencedRelation: "streams"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "chat_messages_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"favorite_games": {
                  Row: {
                    "created_at": string,"game_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"game_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"game_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "favorite_games_game_id_fkey"
      columns: ["game_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "favorite_games_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"follows": {
                  Row: {
                    "created_at": string,"followee_id": string,"follower_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"followee_id": string,"follower_id": string
                  }
                  Update: {
                    "created_at"?: string,"followee_id"?: string,"follower_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "follows_followee_id_fkey"
      columns: ["followee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "follows_follower_id_fkey"
      columns: ["follower_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"game_sessions": {
                  Row: {
                    "chaos_enabled": boolean,"created_at": string,"host_id": string,"omens_enabled": boolean,"partner_id": string | null,"raids_enabled": boolean,"stream_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chaos_enabled"?: boolean,"created_at"?: string,"host_id": string,"omens_enabled"?: boolean,"partner_id"?: string | null,"raids_enabled"?: boolean,"stream_id": string
                  }
                  Update: {
                    "chaos_enabled"?: boolean,"created_at"?: string,"host_id"?: string,"omens_enabled"?: boolean,"partner_id"?: string | null,"raids_enabled"?: boolean,"stream_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "game_sessions_host_id_fkey"
      columns: ["host_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "game_sessions_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "game_sessions_stream_id_fkey"
      columns: ["stream_id"]
isOneToOne: true
      referencedRelation: "streams"
      referencedColumns: ["id"]
    }
                  ]
                },"games": {
                  Row: {
                    "color": string,"cover_art_url": string | null,"created_at": string,"id": string,"is_original": boolean,"name": string,"play_url": string | null,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string,"cover_art_url"?: string | null,"created_at"?: string,"id"?: string,"is_original"?: boolean,"name": string,"play_url"?: string | null,"slug": string
                  }
                  Update: {
                    "color"?: string,"cover_art_url"?: string | null,"created_at"?: string,"id"?: string,"is_original"?: boolean,"name"?: string,"play_url"?: string | null,"slug"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"bio": string | null,"created_at": string,"id": string,"username": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_url"?: string | null,"bio"?: string | null,"created_at"?: string,"id": string,"username": string
                  }
                  Update: {
                    "avatar_url"?: string | null,"bio"?: string | null,"created_at"?: string,"id"?: string,"username"?: string
                  }
                  Relationships: [
                    
                  ]
                },"reactions": {
                  Row: {
                    "created_at": string,"id": number,"stream_id": string,"type": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: never,"stream_id": string,"type"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: never,"stream_id"?: string,"type"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reactions_stream_id_fkey"
      columns: ["stream_id"]
isOneToOne: false
      referencedRelation: "streams"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reactions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"reports": {
                  Row: {
                    "created_at": string,"id": string,"reason": string,"reporter_id": string,"status": Database["public"]['Enums']["report_status"],"target_id": string,"target_type": Database["public"]['Enums']["report_target"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"reason": string,"reporter_id"?: string,"status"?: Database["public"]['Enums']["report_status"],"target_id": string,"target_type": Database["public"]['Enums']["report_target"]
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"reason"?: string,"reporter_id"?: string,"status"?: Database["public"]['Enums']["report_status"],"target_id"?: string,"target_type"?: Database["public"]['Enums']["report_target"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "reports_reporter_id_fkey"
      columns: ["reporter_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stream_keys": {
                  Row: {
                    "created_at": string,"ingest_url": string | null,"playback_id": string | null,"playback_url": string | null,"provider": string,"provider_stream_id": string,"stream_key": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ingest_url"?: string | null,"playback_id"?: string | null,"playback_url"?: string | null,"provider": string,"provider_stream_id": string,"stream_key": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"ingest_url"?: string | null,"playback_id"?: string | null,"playback_url"?: string | null,"provider"?: string,"provider_stream_id"?: string,"stream_key"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stream_keys_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stream_viewers": {
                  Row: {
                    "seen_at": string,"stream_id": string,"viewer_key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "seen_at"?: string,"stream_id": string,"viewer_key": string
                  }
                  Update: {
                    "seen_at"?: string,"stream_id"?: string,"viewer_key"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stream_viewers_stream_id_fkey"
      columns: ["stream_id"]
isOneToOne: false
      referencedRelation: "streams"
      referencedColumns: ["id"]
    }
                  ]
                },"streams": {
                  Row: {
                    "created_at": string,"ended_at": string | null,"game_id": string,"id": string,"orientation": Database["public"]['Enums']["stream_orientation"],"peak_viewer_count": number,"playback_id": string | null,"playback_url": string | null,"started_at": string | null,"status": Database["public"]['Enums']["stream_status"],"title": string,"user_id": string,"viewer_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ended_at"?: string | null,"game_id": string,"id"?: string,"orientation"?: Database["public"]['Enums']["stream_orientation"],"peak_viewer_count"?: number,"playback_id"?: string | null,"playback_url"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["stream_status"],"title": string,"user_id": string,"viewer_count"?: number
                  }
                  Update: {
                    "created_at"?: string,"ended_at"?: string | null,"game_id"?: string,"id"?: string,"orientation"?: Database["public"]['Enums']["stream_orientation"],"peak_viewer_count"?: number,"playback_id"?: string | null,"playback_url"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["stream_status"],"title"?: string,"user_id"?: string,"viewer_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "streams_game_id_fkey"
      columns: ["game_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "streams_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "apply_stream_event":
{ Args: { "channel_id": string,"event": string,"event_at": string,"session_id": string }; Returns: string
                           },
"can_stream":
{ Args: { "uid": string }; Returns: boolean
                           },
"claim_viewer_cooldown":
{ Args: { "cooldown": string,"seconds": number,"viewer": string }; Returns: number
                           },
"end_my_stream":
{ Args: { "target": string }; Returns: string
                           },
"get_discover_games":
{ Args: Record<PropertyKey, never>; Returns: {
              "color": string,"cover_art_url": string,"game_id": string,"is_original": boolean,"live_count": number,"name": string,"play_url": string,"slug": string,"viewer_count": number
            }[]
                           },
"get_feed":
{ Args: { "cursor"?: string,"favorite_game_ids"?: (string)[],"mode"?: string,"page_size"?: number }; Returns: {
              "game_color": string,"game_id": string,"game_name": string,"is_followed": boolean,"next_cursor": string,"orientation": Database["public"]['Enums']["stream_orientation"],"playback_id": string,"playback_url": string,"score": number,"started_at": string,"stream_id": string,"streamer_avatar_url": string,"streamer_id": string,"streamer_username": string,"title": string,"viewer_count": number
            }[]
                           },
"get_live_feed":
{ Args: { "page_size"?: number }; Returns: {
              "game_color": string,"game_id": string,"game_name": string,"orientation": Database["public"]['Enums']["stream_orientation"],"playback_id": string,"playback_url": string,"started_at": string,"stream_id": string,"streamer_avatar_url": string,"streamer_id": string,"streamer_username": string,"title": string,"viewer_count": number
            }[]
                           },
"get_live_streams":
{ Args: { "cursor"?: string,"game"?: string,"page_size"?: number }; Returns: {
              "game_color": string,"game_id": string,"game_name": string,"is_followed": boolean,"next_cursor": string,"orientation": Database["public"]['Enums']["stream_orientation"],"playback_id": string,"playback_url": string,"started_at": string,"stream_id": string,"streamer_avatar_url": string,"streamer_id": string,"streamer_username": string,"title": string,"viewer_count": number
            }[]
                           },
"get_profile_counts":
{ Args: { "profile_id": string }; Returns: {
              "follower_count": number,"following_count": number
            }[]
                           },
"get_stream_summary":
{ Args: { "stream_id": string }; Returns: {
              "chat_message_count": number,"duration_seconds": number,"ended_at": string,"new_follower_count": number,"peak_viewer_count": number,"reaction_count": number,"started_at": string,"status": Database["public"]['Enums']["stream_status"]
            }[]
                           },
"get_usually_live":
{ Args: { "favorite_game_ids"?: (string)[],"max_rows"?: number }; Returns: {
              "game_color": string,"game_id": string,"game_name": string,"is_followed": boolean,"last_live_at": string,"streamer_avatar_url": string,"streamer_id": string,"streamer_username": string
            }[]
                           },
"has_blocked_me":
{ Args: { "other": string }; Returns: boolean
                           },
"heartbeat_stream":
{ Args: { "anon_key"?: string,"target_stream": string }; Returns: undefined
                           },
"is_username_available":
{ Args: { "name": string }; Returns: boolean
                           },
"ringward_topic_stream_id":
{ Args: { "prefix": string,"topic": string }; Returns: string
                           }
          }
          Enums: {
            "report_status": "open"|"reviewed"|"actioned"|"dismissed","report_target": "user"|"stream"|"chat_message","stream_orientation": "landscape"|"portrait","stream_status": "pending"|"live"|"ended"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "report_status": ["open", "reviewed", "actioned", "dismissed"],"report_target": ["user", "stream", "chat_message"],"stream_orientation": ["landscape", "portrait"],"stream_status": ["pending", "live", "ended"]
          }
        }
} as const
