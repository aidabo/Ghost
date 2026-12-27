/* String Column Sizes Information
 * (From: https://github.com/TryGhost/Ghost/pull/7932)
 *
 * Small strings = length 50
 * Medium strings = length 191
 * Large strings = length 1000-2000
 * Text = length 65535 (64 KiB)
 * Long text = length 1,000,000,000
 */
module.exports = {
    newsletters: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        uuid: {type: 'string', maxlength: 36, nullable: false, unique: true, validations: {isUUID: true}},
        name: {type: 'string', maxlength: 191, nullable: false, unique: true},
        description: {type: 'string', maxlength: 2000, nullable: true},
        feedback_enabled: {type: 'boolean', nullable: false, defaultTo: false},
        slug: {type: 'string', maxlength: 191, nullable: false, unique: true},
        sender_name: {type: 'string', maxlength: 191, nullable: true},
        sender_email: {type: 'string', maxlength: 191, nullable: true},
        sender_reply_to: {type: 'string', maxlength: 191, nullable: false, defaultTo: 'newsletter'},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'active', validations: {isIn: [['active', 'archived']]}},
        visibility: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'members'
        },
        subscribe_on_signup: {type: 'boolean', nullable: false, defaultTo: true},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        header_image: {type: 'string', maxlength: 2000, nullable: true},
        show_header_icon: {type: 'boolean', nullable: false, defaultTo: true},
        show_header_title: {type: 'boolean', nullable: false, defaultTo: true},
        show_excerpt: {type: 'boolean', nullable: false, defaultTo: false},
        title_font_category: {type: 'string', maxlength: 191, nullable: false, defaultTo: 'sans_serif', validations: {isIn: [['serif', 'sans_serif']]}},
        title_alignment: {type: 'string', maxlength: 191, nullable: false, defaultTo: 'center', validations: {isIn: [['center', 'left']]}},
        show_feature_image: {type: 'boolean', nullable: false, defaultTo: true},
        body_font_category: {type: 'string', maxlength: 191, nullable: false, defaultTo: 'sans_serif', validations: {isIn: [['serif', 'sans_serif']]}},
        footer_content: {type: 'text', maxlength: 1000000000, nullable: true},
        show_badge: {type: 'boolean', nullable: false, defaultTo: true},
        show_header_name: {type: 'boolean', nullable: false, defaultTo: true},
        show_post_title_section: {type: 'boolean', nullable: false, defaultTo: true},
        show_comment_cta: {type: 'boolean', nullable: false, defaultTo: true},
        show_subscription_details: {type: 'boolean', nullable: false, defaultTo: false},
        show_latest_posts: {type: 'boolean', nullable: false, defaultTo: false},
        background_color: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'light'},
        border_color: {type: 'string', maxlength: 50, nullable: true},
        title_color: {type: 'string', maxlength: 50, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    posts: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        uuid: {type: 'string', maxlength: 36, nullable: false, index: true, validations: {isUUID: true}},
        title: {type: 'string', maxlength: 2000, nullable: false, validations: {isLength: {max: 255}}},
        slug: {type: 'string', maxlength: 191, nullable: false},
        mobiledoc: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        lexical: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        html: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        comment_id: {type: 'string', maxlength: 50, nullable: true},
        plaintext: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        feature_image: {type: 'string', maxlength: 2000, nullable: true},
        featured: {type: 'boolean', nullable: false, defaultTo: false},
        type: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'post', validations: {isIn: [['post', 'page']]}},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'draft', validations: {isIn: [['published', 'draft', 'scheduled', 'sent', 'hidden']]}},
        // NOTE: unused at the moment and reserved for future features
        locale: {type: 'string', maxlength: 6, nullable: true},
        visibility: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'public'
        },
        email_recipient_filter: {
            type: 'text',
            maxlength: 1000000000,
            nullable: false
        },
        created_at: {type: 'dateTime', nullable: false},
        /**
         * @deprecated: https://github.com/TryGhost/Ghost/issues/10286
         *
         * This is valid for all x_by fields.
         */
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true, index: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true},
        published_at: {type: 'dateTime', nullable: true, index: true},
        published_by: {type: 'string', maxlength: 24, nullable: true},
        custom_excerpt: {type: 'string', maxlength: 2000, nullable: true, validations: {isLength: {max: 300}}},
        codeinjection_head: {type: 'text', maxlength: 65535, nullable: true},
        codeinjection_foot: {type: 'text', maxlength: 65535, nullable: true},
        custom_template: {type: 'string', maxlength: 100, nullable: true},
        canonical_url: {type: 'text', maxlength: 2000, nullable: true},
        newsletter_id: {type: 'string', maxlength: 24, nullable: true, references: 'newsletters.id'},
        show_title_and_feature_image: {type: 'boolean', nullable: false, defaultTo: true},

        group_id: {type: 'string', maxlength: 24, nullable: true},
        /**
         * group.type === 'public' -> public_post = true
         * group.type !== 'public' -> public_post = false
         * no group -> public_post = true
         */
        public_post: {type: 'boolean', nullable: false, index: true, defaultTo: true},
        related_date: {type: 'dateTime', nullable: true, index: true},
        related_events: {type: 'string', maxlength: 2000, nullable: true},
        post_approved: {type: 'boolean', nullable: false, index: true, defaultTo: true},
        post_comment_closed: {type: 'boolean', nullable: true, defaultTo: false},

        /*custom page data*/
        '@@INDEXES@@': [
            ['type', 'status', 'updated_at'],
            ['group_id', 'status', 'updated_at']
        ],
        '@@UNIQUE_CONSTRAINTS@@': [
            ['slug', 'type']
        ]
    },
    posts_meta: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, references: 'posts.id', unique: true},
        og_image: {type: 'string', maxlength: 2000, nullable: true},
        og_title: {type: 'string', maxlength: 300, nullable: true},
        og_description: {type: 'string', maxlength: 500, nullable: true},
        twitter_image: {type: 'string', maxlength: 2000, nullable: true},
        twitter_title: {type: 'string', maxlength: 300, nullable: true},
        twitter_description: {type: 'string', maxlength: 500, nullable: true},
        meta_title: {type: 'string', maxlength: 2000, nullable: true, validations: {isLength: {max: 300}}},
        meta_description: {type: 'string', maxlength: 2000, nullable: true, validations: {isLength: {max: 500}}},
        email_subject: {type: 'string', maxlength: 300, nullable: true},
        frontmatter: {type: 'text', maxlength: 65535, nullable: true},
        feature_image_alt: {type: 'string', maxlength: 191, nullable: true},
        feature_image_caption: {type: 'text', maxlength: 65535, nullable: true},
        email_only: {type: 'boolean', nullable: false, defaultTo: false}
    },
    // NOTE: this is the staff table
    users: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 191, nullable: false},
        slug: {type: 'string', maxlength: 191, nullable: false, unique: true},
        media_folder_alias: {type: 'string', maxlength: 32, nullable: true, unique: true},
        password: {type: 'string', maxlength: 60, nullable: false},
        email: {type: 'string', maxlength: 191, nullable: false, unique: true, validations: {isEmail: true}},
        profile_image: {type: 'string', maxlength: 2000, nullable: true},
        cover_image: {type: 'string', maxlength: 2000, nullable: true},
        bio: {type: 'text', maxlength: 65535, nullable: true, validations: {isLength: {max: 5000}}},
        website: {type: 'string', maxlength: 2000, nullable: true, validations: {isEmptyOrURL: true}},
        location: {type: 'text', maxlength: 65535, nullable: true, validations: {isLength: {max: 150}}},
        facebook: {type: 'string', maxlength: 2000, nullable: true},
        twitter: {type: 'string', maxlength: 2000, nullable: true},
        accessibility: {type: 'text', maxlength: 65535, nullable: true},
        status: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'active',
            validations: {
                isIn: [[
                    'active',
                    'inactive',
                    'locked',
                    'warn-1',
                    'warn-2',
                    'warn-3',
                    'warn-4'
                ]]
            }
        },
        // NOTE: unused at the moment and reserved for future features
        locale: {type: 'string', maxlength: 6, nullable: true},
        visibility: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'public',
            validations: {isIn: [['public']]}
        },
        meta_title: {type: 'string', maxlength: 2000, nullable: true, validations: {isLength: {max: 300}}},
        meta_description: {type: 'string', maxlength: 2000, nullable: true, validations: {isLength: {max: 500}}},
        tour: {type: 'text', maxlength: 65535, nullable: true},
        // NOTE: Used to determine whether a user has logged in previously
        last_seen: {type: 'dateTime', nullable: true},
        comment_notifications: {type: 'boolean', nullable: false, defaultTo: true},
        free_member_signup_notification: {type: 'boolean', nullable: false, defaultTo: true},
        paid_subscription_started_notification: {type: 'boolean', nullable: false, defaultTo: true},
        paid_subscription_canceled_notification: {type: 'boolean', nullable: false, defaultTo: false},
        mention_notifications: {type: 'boolean', nullable: false, defaultTo: true},
        recommendation_notifications: {type: 'boolean', nullable: false, defaultTo: true},
        milestone_notifications: {type: 'boolean', nullable: false, defaultTo: true},
        donation_notifications: {type: 'boolean', nullable: false, defaultTo: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    posts_authors: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, references: 'posts.id'},
        author_id: {type: 'string', maxlength: 24, nullable: false, references: 'users.id'},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0}
    },
    roles: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 50, nullable: false, unique: true},
        description: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    roles_users: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        role_id: {type: 'string', maxlength: 24, nullable: false},
        user_id: {type: 'string', maxlength: 24, nullable: false}
    },
    permissions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 50, nullable: false, unique: true},
        object_type: {type: 'string', maxlength: 50, nullable: false},
        action_type: {type: 'string', maxlength: 50, nullable: false},
        object_id: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    permissions_users: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: false},
        permission_id: {type: 'string', maxlength: 24, nullable: false}
    },
    permissions_roles: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        role_id: {type: 'string', maxlength: 24, nullable: false},
        permission_id: {type: 'string', maxlength: 24, nullable: false}
    },
    settings: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        group: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'core',
            validations: {
                isIn: [[
                    'amp',
                    'core',
                    'email',
                    'labs',
                    'members',
                    'portal',
                    'private',
                    'site',
                    'slack',
                    'theme',
                    'unsplash',
                    'views'
                ]]
            }
        },
        key: {type: 'string', maxlength: 50, nullable: false, unique: true},
        // NOTE: as JSON objects are no longer stored in `value` we could potentially reduce the maxlength
        value: {type: 'text', maxlength: 65535, nullable: true},
        type: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            validations: {
                isIn: [[
                    'array',
                    'string',
                    'number',
                    'boolean',
                    'object'
                ]]
            }
        },
        flags: {type: 'string', maxlength: 50, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    tags: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 191, nullable: false, validations: {matches: /^([^,]|$)/}},
        slug: {type: 'string', maxlength: 191, nullable: false, unique: true},
        description: {type: 'text', maxlength: 65535, nullable: true, validations: {isLength: {max: 500}}},
        feature_image: {type: 'string', maxlength: 2000, nullable: true},
        parent_id: {type: 'string', nullable: true},
        visibility: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'public',
            validations: {isIn: [['public', 'internal']]}
        },
        og_image: {type: 'string', maxlength: 2000, nullable: true},
        og_title: {type: 'string', maxlength: 300, nullable: true},
        og_description: {type: 'string', maxlength: 500, nullable: true},
        twitter_image: {type: 'string', maxlength: 2000, nullable: true},
        twitter_title: {type: 'string', maxlength: 300, nullable: true},
        twitter_description: {type: 'string', maxlength: 500, nullable: true},
        meta_title: {type: 'string', maxlength: 2000, nullable: true, validations: {isLength: {max: 300}}},
        meta_description: {type: 'string', maxlength: 2000, nullable: true, validations: {isLength: {max: 500}}},
        codeinjection_head: {type: 'text', maxlength: 65535, nullable: true},
        codeinjection_foot: {type: 'text', maxlength: 65535, nullable: true},
        canonical_url: {type: 'string', maxlength: 2000, nullable: true},
        accent_color: {type: 'string', maxlength: 50, nullable: true},
        classification: {type: 'string', maxlength: 100, nullable: true},
        // イベントのタグの見られる範囲: social_groups.id（null＝公開）。jibunsee-react docs/planning/event-group-plan.md G1
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    posts_tags: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, references: 'posts.id'},
        tag_id: {type: 'string', maxlength: 24, nullable: false, references: 'tags.id'},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        '@@INDEXES@@': [
            ['post_id', 'tag_id']
        ]
    },
    invites: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        role_id: {type: 'string', maxlength: 24, nullable: false},
        status: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'pending',
            // accepted: 登録が済んだ招待（消さずに残し、招待の画面の履歴に「登録済み」と出す。jibunsee-react docs/planning/invite-links.md）
            validations: {isIn: [['pending', 'sent', 'accepted']]}
        },
        token: {type: 'string', maxlength: 191, nullable: false, unique: true},
        email: {type: 'string', maxlength: 191, nullable: false, unique: true, validations: {isEmail: true}},
        expires: {type: 'bigInteger', nullable: false},
        // 家族・グループの招待: 登録したらこのグループに入る（無ければ一般ユーザーの招待。jibunsee-react docs/planning/invite-links.md の D3）
        group_id: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    brute: {
        key: {type: 'string', maxlength: 191, primary: true},
        firstRequest: {type: 'bigInteger'},
        lastRequest: {type: 'bigInteger'},
        lifetime: {type: 'bigInteger'},
        count: {type: 'integer'}
    },
    sessions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        session_id: {type: 'string', maxlength: 32, nullable: false, unique: true},
        user_id: {type: 'string', maxlength: 24, nullable: false},
        session_data: {type: 'string', maxlength: 2000, nullable: false},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    integrations: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        type: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'custom',
            validations: {isIn: [['internal', 'builtin', 'custom', 'core']]}
        },
        name: {type: 'string', maxlength: 191, nullable: false},
        slug: {type: 'string', maxlength: 191, nullable: false, unique: true},
        icon_image: {type: 'string', maxlength: 2000, nullable: true},
        description: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    webhooks: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        event: {type: 'string', maxlength: 50, nullable: false, validations: {isLowercase: true}},
        target_url: {type: 'string', maxlength: 2000, nullable: false},
        name: {type: 'string', maxlength: 191, nullable: true},
        secret: {type: 'string', maxlength: 191, nullable: true},
        // @NOTE: the defaultTo does not make sense to set on DB layer as it leads to unnecessary maintenance every major release
        //       would be ideal if we can remove the default and instead have "isIn" validation checking if it's a valid version e.g: 'v3', 'v4', 'canary'
        api_version: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'v2'},
        // NOTE: integration_id column needs "nullable: true" -> "nullable: false" migration (recreate table with nullable: false)
        // CASE: Ghost instances initialized pre 4.0 will have this column set to nullable: true in db schema
        integration_id: {type: 'string', maxlength: 24, nullable: false, references: 'integrations.id', cascadeDelete: true},
        last_triggered_at: {type: 'dateTime', nullable: true},
        last_triggered_status: {type: 'string', maxlength: 50, nullable: true},
        last_triggered_error: {type: 'string', maxlength: 50, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    api_keys: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        type: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            validations: {isIn: [['content', 'admin']]}
        },
        secret: {
            type: 'string',
            maxlength: 191,
            nullable: false,
            unique: true,
            validations: {isLength: {min: 26, max: 128}}
        },
        role_id: {type: 'string', maxlength: 24, nullable: true},
        // integration_id is nullable to allow "internal" API keys that don't show in the UI
        integration_id: {type: 'string', maxlength: 24, nullable: true},
        user_id: {type: 'string', maxlength: 24, nullable: true},
        last_seen_at: {type: 'dateTime', nullable: true},
        last_seen_version: {type: 'string', maxlength: 50, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    mobiledoc_revisions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        mobiledoc: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        created_at_ts: {type: 'bigInteger', nullable: false},
        created_at: {type: 'dateTime', nullable: false}
    },
    post_revisions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        lexical: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        created_at_ts: {type: 'bigInteger', nullable: false},
        created_at: {type: 'dateTime', nullable: false},
        author_id: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', cascadeDelete: false, constraintName: 'post_revs_author_id_foreign'},
        title: {type: 'string', maxlength: 2000, nullable: true, validations: {isLength: {max: 255}}},
        post_status: {type: 'string', maxlength: 50, nullable: true, validations: {isIn: [['draft', 'published', 'scheduled', 'sent', 'hidden']]}},
        reason: {type: 'string', maxlength: 50, nullable: true},
        feature_image: {type: 'string', maxlength: 2000, nullable: true},
        feature_image_alt: {type: 'string', maxlength: 191, nullable: true},
        feature_image_caption: {type: 'text', maxlength: 65535, nullable: true},
        custom_excerpt: {type: 'string', maxlength: 2000, nullable: true, validations: {isLength: {max: 300}}}
    },
    members: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        uuid: {type: 'string', maxlength: 36, nullable: true, unique: true, validations: {isUUID: true}},
        transient_id: {type: 'string', maxlength: 191, nullable: false, unique: true},
        email: {type: 'string', maxlength: 191, nullable: false, unique: true, validations: {isEmail: true}},
        status: {
            type: 'string', maxlength: 50, nullable: false, defaultTo: 'free', validations: {
                isIn: [['free', 'paid', 'comped']]
            }
        },
        name: {type: 'string', maxlength: 191, nullable: true},
        expertise: {type: 'string', maxlength: 191, nullable: true, validations: {isLength: {max: 50}}},
        note: {type: 'string', maxlength: 2000, nullable: true},
        geolocation: {type: 'string', maxlength: 2000, nullable: true},
        // 画面の言葉（ja・en・zh）。メールの言葉に使う（docs/mail-user-locale.md）。公開の口には出さない
        locale: {type: 'string', maxlength: 6, nullable: true},
        enable_comment_notifications: {type: 'boolean', nullable: false, defaultTo: true},
        email_count: {type: 'integer', unsigned: true, nullable: false, defaultTo: 0},
        email_opened_count: {type: 'integer', unsigned: true, nullable: false, defaultTo: 0},
        email_open_rate: {type: 'integer', unsigned: true, nullable: true, index: true},
        email_disabled: {type: 'boolean', nullable: false, defaultTo: false},
        last_seen_at: {type: 'dateTime', nullable: true},
        last_commented_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    // NOTE: this is the tiers table
    products: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 191, nullable: false},
        slug: {type: 'string', maxlength: 191, nullable: false, unique: true},
        // @deprecated: use a status enum with isIn validation, not an `active` boolean
        active: {type: 'boolean', nullable: false, defaultTo: true},
        welcome_page_url: {type: 'string', maxlength: 2000, nullable: true},
        visibility: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'none',
            validations: {isIn: [['public', 'none']]}
        },
        trial_days: {type: 'integer', unsigned: true, nullable: false, defaultTo: 0},
        description: {type: 'string', maxlength: 191, nullable: true},
        type: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'paid',
            validations: {
                isIn: [['paid', 'free']]
            }
        },
        currency: {type: 'string', maxlength: 50, nullable: true},
        monthly_price: {type: 'integer', unsigned: true, nullable: true},
        yearly_price: {type: 'integer', unsigned: true, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        // To be removed in future
        monthly_price_id: {type: 'string', maxlength: 24, nullable: true},
        yearly_price_id: {type: 'string', maxlength: 24, nullable: true}
    },
    offers: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        // @deprecated: use a status enum with isIn validation, not an `active` boolean
        active: {type: 'boolean', nullable: false, defaultTo: true},
        name: {type: 'string', maxlength: 191, nullable: false, unique: true},
        code: {type: 'string', maxlength: 191, nullable: false, unique: true},
        product_id: {type: 'string', maxlength: 24, nullable: false, references: 'products.id'},
        stripe_coupon_id: {type: 'string', maxlength: 255, nullable: true, unique: true},
        interval: {type: 'string', maxlength: 50, nullable: false, validations: {isIn: [['month', 'year']]}},
        currency: {type: 'string', maxlength: 50, nullable: true},
        discount_type: {type: 'string', maxlength: 50, nullable: false, validations: {isIn: [['percent', 'amount', 'trial']]}},
        discount_amount: {type: 'integer', nullable: false},
        duration: {type: 'string', maxlength: 50, nullable: false, validations: {isIn: [['trial', 'once', 'repeating', 'forever']]}},
        duration_in_months: {type: 'integer', nullable: true},
        portal_title: {type: 'string', maxlength: 191, nullable: true},
        portal_description: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    benefits: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 191, nullable: false},
        slug: {type: 'string', maxlength: 191, nullable: false, unique: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    products_benefits: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        product_id: {type: 'string', maxlength: 24, nullable: false, references: 'products.id', cascadeDelete: true},
        benefit_id: {type: 'string', maxlength: 24, nullable: false, references: 'benefits.id', cascadeDelete: true},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0}
    },
    members_products: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        product_id: {type: 'string', maxlength: 24, nullable: false, references: 'products.id', cascadeDelete: true},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        expiry_at: {type: 'dateTime', nullable: true}
    },
    posts_products: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, references: 'posts.id', cascadeDelete: true},
        product_id: {type: 'string', maxlength: 24, nullable: false, references: 'products.id', cascadeDelete: true},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0}
    },
    members_created_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        created_at: {type: 'dateTime', nullable: false},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        attribution_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        attribution_type: {
            type: 'string', maxlength: 50, nullable: true, validations: {
                isIn: [['url', 'post', 'page', 'author', 'tag']]
            }
        },
        attribution_url: {type: 'string', maxlength: 2000, nullable: true},
        referrer_source: {type: 'string', maxlength: 191, nullable: true},
        referrer_medium: {type: 'string', maxlength: 191, nullable: true},
        referrer_url: {type: 'string', maxlength: 2000, nullable: true},
        source: {
            type: 'string', maxlength: 50, nullable: false, validations: {
                isIn: [['member', 'import', 'system', 'api', 'admin']]
            }
        },
        batch_id: {type: 'string', maxlength: 24, nullable: true}
    },
    members_cancel_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        from_plan: {type: 'string', maxlength: 255, nullable: false},
        created_at: {type: 'dateTime', nullable: false}
    },
    members_payment_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        amount: {type: 'integer', nullable: false},
        // @note: this is longer than originally intended due to a bug - https://github.com/TryGhost/Ghost/pull/15606
        // so we should decide whether we should reduce it down in the future
        currency: {type: 'string', maxlength: 191, nullable: false},
        source: {type: 'string', maxlength: 50, nullable: false},
        created_at: {type: 'dateTime', nullable: false}
    },
    members_login_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false}
    },
    members_email_change_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        to_email: {type: 'string', maxlength: 191, nullable: false, unique: false, validations: {isEmail: true}},
        from_email: {type: 'string', maxlength: 191, nullable: false, unique: false, validations: {isEmail: true}},
        created_at: {type: 'dateTime', nullable: false}
    },
    members_status_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        from_status: {
            type: 'string', maxlength: 50, nullable: true, validations: {
                isIn: [['free', 'paid', 'comped']]
            }
        },
        to_status: {
            type: 'string', maxlength: 50, nullable: true, validations: {
                isIn: [['free', 'paid', 'comped']]
            }
        },
        created_at: {type: 'dateTime', nullable: false}
    },
    members_product_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        product_id: {type: 'string', maxlength: 24, nullable: false, references: 'products.id', cascadeDelete: false},
        action: {
            type: 'string', maxlength: 50, nullable: true, validations: {
                isIn: [['added', 'removed']]
            }
        },
        created_at: {type: 'dateTime', nullable: false}
    },
    members_paid_subscription_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        type: {type: 'string', maxlength: 50, nullable: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        subscription_id: {type: 'string', maxlength: 24, nullable: true},
        from_plan: {type: 'string', maxlength: 255, nullable: true},
        to_plan: {type: 'string', maxlength: 255, nullable: true},
        // @note: this is longer than originally intended due to a bug - https://github.com/TryGhost/Ghost/pull/15606
        // so we should decide whether we should reduce it down in the future
        currency: {type: 'string', maxlength: 191, nullable: false},
        source: {
            type: 'string', maxlength: 50, nullable: false, validations: {
                isIn: [['stripe']]
            }
        },
        mrr_delta: {type: 'integer', nullable: false},
        created_at: {type: 'dateTime', nullable: false}
    },
    labels: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 191, nullable: false, unique: true},
        slug: {type: 'string', maxlength: 191, nullable: false, unique: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    members_labels: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        label_id: {type: 'string', maxlength: 24, nullable: false, references: 'labels.id', cascadeDelete: true},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0}
    },
    members_stripe_customers: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'members.id', cascadeDelete: true},
        customer_id: {type: 'string', maxlength: 255, nullable: false, unique: true},
        name: {type: 'string', maxlength: 191, nullable: true},
        email: {type: 'string', maxlength: 191, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    subscriptions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        type: {
            type: 'string', maxlength: 50, nullable: false, validations: {
                isIn: [['free', 'comped', 'paid']]
            }
        },
        status: {
            type: 'string', maxlength: 50, nullable: false, validations: {
                isIn: [['active', 'expired', 'canceled']]
            }
        },
        member_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'members.id', cascadeDelete: true},
        tier_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'products.id'},

        // These are null if type !== 'paid'
        cadence: {
            type: 'string', maxlength: 50, nullable: true, validations: {
                isIn: [['month', 'year']]
            }
        },
        currency: {type: 'string', maxlength: 50, nullable: true},
        amount: {type: 'integer', nullable: true},

        // e.g. 'stripe'
        payment_provider: {type: 'string', maxlength: 50, nullable: true},
        // e.g. Stripe Subscription Link
        payment_subscription_url: {type: 'string', maxlength: 2000, nullable: true},
        // e.g. Stripe Customer Link
        payment_user_url: {type: 'string', maxlength: 2000, nullable: true},

        offer_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'offers.id'},

        expires_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    members_stripe_customers_subscriptions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        customer_id: {type: 'string', maxlength: 255, nullable: false, unique: false, references: 'members_stripe_customers.customer_id', cascadeDelete: true},
        ghost_subscription_id: {type: 'string', maxlength: 24, nullable: true, references: 'subscriptions.id', constraintName: 'mscs_ghost_subscription_id_foreign', cascadeDelete: true},
        subscription_id: {type: 'string', maxlength: 255, nullable: false, unique: true},
        stripe_price_id: {type: 'string', maxlength: 255, nullable: false, unique: false, index: true, defaultTo: ''},
        status: {type: 'string', maxlength: 50, nullable: false},
        cancel_at_period_end: {type: 'boolean', nullable: false, defaultTo: false},
        cancellation_reason: {type: 'string', maxlength: 500, nullable: true},
        current_period_end: {type: 'dateTime', nullable: false},
        start_date: {type: 'dateTime', nullable: false},
        default_payment_card_last4: {type: 'string', maxlength: 4, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true},
        mrr: {type: 'integer', unsigned: true, nullable: false, defaultTo: 0},
        offer_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'offers.id'},
        trial_start_at: {type: 'dateTime', nullable: true},
        trial_end_at: {type: 'dateTime', nullable: true},
        /* Below fields are now redundant as we link stripe_price_id to stripe_prices table */
        plan_id: {type: 'string', maxlength: 255, nullable: false, unique: false},
        plan_nickname: {type: 'string', maxlength: 50, nullable: false},
        plan_interval: {type: 'string', maxlength: 50, nullable: false},
        plan_amount: {type: 'integer', nullable: false},
        // @note: this is longer than originally intended due to a bug - https://github.com/TryGhost/Ghost/pull/15606
        // so we should decide whether we should reduce it down in the future
        plan_currency: {type: 'string', maxlength: 191, nullable: false}
    },
    members_subscription_created_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        created_at: {type: 'dateTime', nullable: false},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        subscription_id: {type: 'string', maxlength: 24, nullable: false, references: 'members_stripe_customers_subscriptions.id', cascadeDelete: true},
        attribution_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        attribution_type: {
            type: 'string', maxlength: 50, nullable: true, validations: {
                isIn: [['url', 'post', 'page', 'author', 'tag']]
            }
        },
        attribution_url: {type: 'string', maxlength: 2000, nullable: true},
        referrer_source: {type: 'string', maxlength: 191, nullable: true},
        referrer_medium: {type: 'string', maxlength: 191, nullable: true},
        referrer_url: {type: 'string', maxlength: 2000, nullable: true},
        batch_id: {type: 'string', maxlength: 24, nullable: true}
    },
    offer_redemptions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        offer_id: {type: 'string', maxlength: 24, nullable: false, references: 'offers.id', cascadeDelete: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        subscription_id: {type: 'string', maxlength: 24, nullable: false, references: 'members_stripe_customers_subscriptions.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false}
    },
    members_subscribe_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'members.id', cascadeDelete: true},
        subscribed: {type: 'boolean', nullable: false, defaultTo: true},
        created_at: {type: 'dateTime', nullable: false},
        source: {
            type: 'string', maxlength: 50, nullable: true, validations: {
                isIn: [['member', 'import', 'system', 'api', 'admin']]
            }
        },
        newsletter_id: {type: 'string', maxlength: 24, nullable: true, references: 'newsletters.id', cascadeDelete: false}
    },
    donation_payment_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 191, nullable: true},
        email: {type: 'string', maxlength: 191, nullable: false, unique: false, validations: {isEmail: true}},
        member_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'members.id', setNullDelete: true},
        amount: {type: 'integer', nullable: false},
        currency: {type: 'string', maxlength: 50, nullable: false},
        attribution_id: {type: 'string', maxlength: 24, nullable: true},
        attribution_type: {
            type: 'string', maxlength: 50, nullable: true, validations: {
                isIn: [['url', 'post', 'page', 'author', 'tag']]
            }
        },
        attribution_url: {type: 'string', maxlength: 2000, nullable: true},
        referrer_source: {type: 'string', maxlength: 191, nullable: true},
        referrer_medium: {type: 'string', maxlength: 191, nullable: true},
        referrer_url: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        donation_message: {type: 'string', maxlength: 255, nullable: true} // https://docs.stripe.com/payments/checkout/custom-fields
    },
    stripe_products: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        product_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'products.id'},
        stripe_product_id: {type: 'string', maxlength: 255, nullable: false, unique: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    stripe_prices: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        stripe_price_id: {type: 'string', maxlength: 255, nullable: false, unique: true},
        stripe_product_id: {type: 'string', maxlength: 255, nullable: false, unique: false, references: 'stripe_products.stripe_product_id'},
        active: {type: 'boolean', nullable: false},
        nickname: {type: 'string', maxlength: 255, nullable: true},
        // @note: this is longer than originally intended due to a bug - https://github.com/TryGhost/Ghost/pull/15606
        // so we should decide whether we should reduce it down in the future
        currency: {type: 'string', maxlength: 191, nullable: false},
        amount: {type: 'integer', nullable: false},
        type: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'recurring', validations: {isIn: [['recurring', 'one_time', 'donation']]}},
        interval: {type: 'string', maxlength: 50, nullable: true},
        description: {type: 'string', maxlength: 191, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    actions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        resource_id: {type: 'string', maxlength: 24, nullable: true},
        resource_type: {type: 'string', maxlength: 50, nullable: false},
        actor_id: {type: 'string', maxlength: 24, nullable: false},
        actor_type: {type: 'string', maxlength: 50, nullable: false},
        // @NOTE: The event column contains short buzzwords e.g. subscribed, started, added, deleted, edited etc.
        //        We already store and require the target resource type. No need to remember e.g. post.edited
        event: {type: 'string', maxlength: 50, nullable: false},
        // @NOTE: The context object can be used to store information about an action e.g. diffs, meta
        context: {type: 'text', maxlength: 1000000000, nullable: true},
        created_at: {type: 'dateTime', nullable: false}
    },
    emails: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, index: true, unique: true},
        uuid: {type: 'string', maxlength: 36, nullable: false, validations: {isUUID: true}},
        status: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'pending',
            validations: {isIn: [['pending', 'submitting', 'submitted', 'failed']]}
        },
        recipient_filter: {
            type: 'text',
            maxlength: 1000000000,
            nullable: false
        },
        error: {type: 'string', maxlength: 2000, nullable: true},
        error_data: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        email_count: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        delivered_count: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        opened_count: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        failed_count: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        subject: {type: 'string', maxlength: 300, nullable: true},
        from: {type: 'string', maxlength: 2000, nullable: true},
        reply_to: {type: 'string', maxlength: 2000, nullable: true},
        html: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        plaintext: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        source: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        source_type: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'html',
            validations: {isIn: [['html', 'lexical', 'mobiledoc']]}
        },
        track_opens: {type: 'boolean', nullable: false, defaultTo: false},
        track_clicks: {type: 'boolean', nullable: false, defaultTo: false},
        feedback_enabled: {type: 'boolean', nullable: false, defaultTo: false},
        submitted_at: {type: 'dateTime', nullable: false},
        newsletter_id: {type: 'string', maxlength: 24, nullable: true, references: 'newsletters.id'},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    email_batches: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        email_id: {type: 'string', maxlength: 24, nullable: false, references: 'emails.id'},
        provider_id: {type: 'string', maxlength: 255, nullable: true},
        status: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'pending',
            validations: {isIn: [['pending', 'submitting', 'submitted', 'failed']]}
        },
        member_segment: {type: 'text', maxlength: 2000, nullable: true},
        error_status_code: {type: 'integer', nullable: true, unsigned: true},
        error_message: {type: 'string', maxlength: 2000, nullable: true},
        error_data: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },
    email_recipients: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        email_id: {type: 'string', maxlength: 24, nullable: false, references: 'emails.id'},
        member_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        batch_id: {type: 'string', maxlength: 24, nullable: false, references: 'email_batches.id'},
        processed_at: {type: 'dateTime', nullable: true},
        delivered_at: {type: 'dateTime', nullable: true},
        opened_at: {type: 'dateTime', nullable: true},
        failed_at: {type: 'dateTime', nullable: true},
        member_uuid: {type: 'string', maxlength: 36, nullable: false},
        member_email: {type: 'string', maxlength: 191, nullable: false},
        member_name: {type: 'string', maxlength: 191, nullable: true},
        '@@INDEXES@@': [
            ['email_id', 'member_email'],
            ['email_id', 'delivered_at'],
            ['email_id', 'opened_at'],
            ['email_id', 'failed_at']
        ]
    },
    email_recipient_failures: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        email_id: {type: 'string', maxlength: 24, nullable: false, references: 'emails.id'},
        member_id: {type: 'string', maxlength: 24, nullable: true},
        email_recipient_id: {type: 'string', maxlength: 24, nullable: false, references: 'email_recipients.id'},
        code: {type: 'integer', nullable: false, unsigned: true},
        enhanced_code: {type: 'string', maxlength: 50, nullable: true},
        message: {type: 'string', maxlength: 2000, nullable: false},
        severity: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            defaultTo: 'permanent',
            validations: {isIn: [['temporary', 'permanent']]}
        },
        failed_at: {type: 'dateTime', nullable: false},
        event_id: {type: 'string', maxlength: 255, nullable: true}
    },
    tokens: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        token: {type: 'string', maxlength: 32, nullable: false, index: true},
        data: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        first_used_at: {type: 'dateTime', nullable: true},
        used_count: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        created_by: {type: 'string', maxlength: 24, nullable: false}
    },
    snippets: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 191, nullable: false, unique: true},
        mobiledoc: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: false},
        lexical: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    custom_theme_settings: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        theme: {type: 'string', maxlength: 191, nullable: false},
        key: {type: 'string', maxlength: 191, nullable: false},
        type: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            validations: {
                isIn: [[
                    'select',
                    'boolean',
                    'color',
                    'text',
                    'image'
                ]]
            }
        },
        value: {type: 'text', maxlength: 65535, nullable: true}
    },
    members_newsletters: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        newsletter_id: {type: 'string', maxlength: 24, nullable: false, references: 'newsletters.id', cascadeDelete: true},
        '@@INDEXES@@': [
            ['newsletter_id', 'member_id']
        ]
    },
    comments: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'posts.id', cascadeDelete: true},
        member_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'members.id', setNullDelete: true},
        parent_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'comments.id', cascadeDelete: true},
        in_reply_to_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'comments.id', setNullDelete: true},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'published', validations: {isIn: [['published', 'hidden', 'deleted']]}},
        html: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        edited_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },
    comment_likes: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        comment_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'comments.id', cascadeDelete: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'members.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },
    comment_reports: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        comment_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'comments.id', cascadeDelete: true},
        member_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'members.id', setNullDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },
    jobs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 191, nullable: false, unique: true},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'queued', validations: {isIn: [['started', 'finished', 'failed', 'queued']]}},
        started_at: {type: 'dateTime', nullable: true},
        finished_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        metadata: {type: 'string', maxlength: 2000, nullable: true},
        queue_entry: {type: 'integer', nullable: true, unsigned: true}
    },
    redirects: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        from: {type: 'string', maxlength: 191, nullable: false, index: true},
        to: {type: 'string', maxlength: 2000, nullable: false},
        post_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'posts.id', setNullDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    members_click_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        redirect_id: {type: 'string', maxlength: 24, nullable: false, references: 'redirects.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false}
    },
    members_feedback: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        score: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, references: 'posts.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    suppressions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        email: {type: 'string', maxlength: 191, nullable: false, unique: true, validations: {isEmail: true}},
        email_id: {type: 'string', maxlength: 24, nullable: true, references: 'emails.id'},
        reason: {
            type: 'string',
            maxlength: 50,
            nullable: false,
            validations: {
                isIn: [[
                    'spam',
                    'bounce'
                ]]
            }
        },
        created_at: {type: 'dateTime', nullable: false}
    },
    email_spam_complaint_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, references: 'members.id', cascadeDelete: true},
        email_id: {type: 'string', maxlength: 24, nullable: false, references: 'emails.id'},
        email_address: {type: 'string', maxlength: 191, nullable: false, unique: false, validations: {isEmail: true}},
        created_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['email_id', 'member_id']
        ]
    },
    mentions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        source: {type: 'string', maxlength: 2000, nullable: false},
        source_title: {type: 'string', maxlength: 2000, nullable: true},
        source_site_title: {type: 'string', maxlength: 2000, nullable: true},
        source_excerpt: {type: 'string', maxlength: 2000, nullable: true},
        source_author: {type: 'string', maxlength: 2000, nullable: true},
        source_featured_image: {type: 'string', maxlength: 2000, nullable: true},
        source_favicon: {type: 'string', maxlength: 2000, nullable: true},
        target: {type: 'string', maxlength: 2000, nullable: false},
        resource_id: {type: 'string', maxlength: 24, nullable: true},
        resource_type: {type: 'string', maxlength: 50, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        payload: {type: 'text', maxlength: 65535, nullable: true},
        deleted: {type: 'boolean', nullable: false, defaultTo: false},
        verified: {type: 'boolean', nullable: false, defaultTo: false}
    },
    milestones: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        type: {type: 'string', maxlength: 24, nullable: false},
        value: {type: 'integer', nullable: false},
        currency: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        email_sent_at: {type: 'dateTime', nullable: true}
    },
    temp_mail_events: {
        id: {type: 'string', maxlength: 100, nullable: false, primary: true},
        type: {type: 'string', maxlength: 50, nullable: false},
        message_id: {type: 'string', maxlength: 150, nullable: false},
        recipient: {type: 'string', maxlength: 191, nullable: false},
        occurred_at: {type: 'dateTime', nullable: false}
    },
    collections: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        title: {type: 'string', maxlength: 191, nullable: false},
        slug: {type: 'string', maxlength: 191, nullable: false, unique: true},
        description: {type: 'string', maxlength: 2000, nullable: true},
        type: {type: 'string', maxlength: 50, nullable: false},
        filter: {type: 'text', maxlength: 1000000000, nullable: true},
        feature_image: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    collections_posts: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        collection_id: {type: 'string', maxlength: 24, nullable: false, references: 'collections.id', cascadeDelete: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, references: 'posts.id', cascadeDelete: true},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0}
    },
    recommendations: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        url: {type: 'string', maxlength: 2000, nullable: false},
        title: {type: 'string', maxlength: 2000, nullable: false},
        excerpt: {type: 'string', maxlength: 2000, nullable: true},
        featured_image: {type: 'string', maxlength: 2000, nullable: true},
        favicon: {type: 'string', maxlength: 2000, nullable: true},
        description: {type: 'string', maxlength: 2000, nullable: true},
        one_click_subscribe: {type: 'boolean', nullable: false, defaultTo: false},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    recommendation_click_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        recommendation_id: {type: 'string', maxlength: 24, nullable: false, references: 'recommendations.id', unique: false, cascadeDelete: true},
        member_id: {type: 'string', maxlength: 24, nullable: true, references: 'members.id', unique: false, setNullDelete: true},
        created_at: {type: 'dateTime', nullable: false}
    },
    recommendation_subscribe_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        recommendation_id: {type: 'string', maxlength: 24, nullable: false, references: 'recommendations.id', unique: false, cascadeDelete: true},
        member_id: {type: 'string', maxlength: 24, nullable: true, references: 'members.id', unique: false, setNullDelete: true},
        created_at: {type: 'dateTime', nullable: false}
    },

    //202504 add custom social tables begin
    social_bookmarks: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'users.id', cascadeDelete: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'posts.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['user_id', 'post_id']
        ]
    },
    social_follows: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        followed_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'users.id', cascadeDelete: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'users.id', cascadeDelete: true},
        follow_couple: {type: 'string', maxlength: 48, nullable: false, unique: true, index: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false}
    },
    social_favors: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'users.id', cascadeDelete: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'posts.id', cascadeDelete: true},
        type: {type: 'string', maxlength: 24, nullable: false, defaultTo: 'like'},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['user_id', 'post_id']
        ]
    },
    social_forwards: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        sender_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'users.id', cascadeDelete: true},
        receiver_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'users.id', cascadeDelete: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'posts.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['sender_id', 'receiver_id', 'post_id']
        ]
    },
    social_groups: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        creator_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'users.id', cascadeDelete: true},
        group_name: {type: 'string', maxlength: 240, nullable: false, unique: true, index: true},
        type: {
            type: 'string', maxlength: 60, nullable: false, default: 'family', index: true,
            validations: {
                isIn: [[
                    'public',
                    'family',
                    'company',
                    'private',
                    'secret'
                ]]
            }
        }, /// e.g., public, private, secret, family, company
        status: {
            type: 'string', maxlength: 60, nullable: false, default: 'active', index: true,
            validations: {
                isIn: [[
                    'approval',
                    'active',
                    'archived'
                ]]
            }
        }, /// e.g., waitapproval active, archived
        max_members: {type: 'integer', nullable: false, unsigned: true, defaultTo: 100},
        group_image: {type: 'string', maxlength: 2000, nullable: true},
        media_folder_alias: {type: 'string', maxlength: 32, nullable: true, unique: true, index: true},
        require_approval: {type: 'boolean', nullable: true, defaultTo: false}, // ← new
        optional_settings: {type: 'json', nullable: true, defaultTo: {}}, // ← new
        approved_at: {type: 'dateTime', nullable: true},
        approved_by: {type: 'string', maxlength: 24, nullable: true},
        description: {type: 'text', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    social_group_members: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        group_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'social_groups.id', cascadeDelete: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'users.id', cascadeDelete: true},
        status: {type: 'string', maxlength: 60, nullable: false, default: 'active', index: true, validations: {isIn: [['active', 'disabled']]}},
        role_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'roles.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['group_id', 'user_id']
        ]
    },
    social_post_comments: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, unique: false, index: true, references: 'posts.id', cascadeDelete: true},
        parent_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'social_post_comments.id', cascadeDelete: true},
        in_reply_to_id: {type: 'string', maxlength: 24, nullable: true, unique: false, references: 'social_post_comments.id', setNullDelete: true},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'published', validations: {isIn: [['published', 'hidden', 'deleted']]}},
        html: {type: 'text', maxlength: 1024, fieldtype: 'long', nullable: false},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: true},
        edited_at: {type: 'dateTime', nullable: true},
        '@@INDEXES@@': [
            ['post_id', 'status']
        ]
    },
    social_post_comment_likes: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        comment_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'social_post_comments.id', cascadeDelete: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'users.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },
    social_post_comment_reports: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        comment_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'social_post_comments.id', cascadeDelete: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'users.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },
    social_components: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        slug: {type: 'string', maxlength: 191, nullable: true, unique: true},
        public_path: {type: 'string', maxlength: 191, nullable: true, unique: true},
        type: {type: 'string', maxlength: 60, nullable: false, index: true},
        title: {type: 'string', maxlength: 191, nullable: false},
        tag: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'tags.id', setNullDelete: true},
        excerpt: {type: 'string', maxlength: 500, nullable: true},
        image: {type: 'string', maxlength: 500, nullable: true},
        attributes: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        layout: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        source: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'draft', validations: {isIn: [['published', 'draft']]}},
        published_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    social_charts: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        slug: {type: 'string', maxlength: 191, nullable: true, unique: true},
        title: {type: 'string', maxlength: 191, nullable: false},
        excerpt: {type: 'string', maxlength: 500, nullable: true},
        image: {type: 'string', maxlength: 500, nullable: true},
        chart_props: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'draft', validations: {isIn: [['published', 'draft']]}},
        published_at: {type: 'dateTime', nullable: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        category: {type: 'string', maxlength: 100, nullable: true},
        thumbnail: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: true}
    },
    social_post_components: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, references: 'posts.id'},
        component_id: {type: 'string', maxlength: 24, nullable: false, references: 'social_components.id'},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        '@@INDEXES@@': [
            ['post_id', 'component_id']
        ]
    },

    social_user_logs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, unique: false, references: 'users.id', cascadeDelete: true},
        function_used: {type: 'string', maxlength: 60, nullable: true},
        metadata: {type: 'text', maxlength: 1000000000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },

    social_media_assets: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        // Keep non-indexed because MySQL/InnoDB key length limits are exceeded for utf8mb4 varchar(2000).
        storage_key: {type: 'string', maxlength: 2000, nullable: false},
        storage_key_hash: {type: 'string', maxlength: 64, nullable: true, index: true},
        storage_url: {type: 'string', maxlength: 2000, nullable: false},
        thumbnail_storage_key: {type: 'string', maxlength: 2000, nullable: true},
        thumbnail_url: {type: 'string', maxlength: 2000, nullable: true},
        original_filename: {type: 'string', maxlength: 1000, nullable: true},
        // Display name (alias) a person gives the file. The S3 object and original_filename stay as they are;
        // lists show display_name first. Null = show original_filename.
        display_name: {type: 'string', maxlength: 1000, nullable: true},
        asset_type: {type: 'string', maxlength: 50, nullable: false, index: true},
        owner_scope: {type: 'string', maxlength: 20, nullable: false, index: true},
        user_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'users.id', cascadeDelete: true},
        member_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'members.id', cascadeDelete: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_groups.id', cascadeDelete: true},
        // Media job ID. Keep the initial table creation independent from the
        // social_ai_media_jobs table; the FK is added by a later migration
        // after both tables exist.
        job_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // Deep Zoom source-PDF link. A plain indexed link, NOT a FK: the upload
        // flow finalizes the source-PDF asset BEFORE the social_ai_dzi_jobs row
        // is created, so a FK here would always fail its referential check at
        // insert time. Cleanup is done explicitly in the DZI destroy endpoint
        // (delete assets WHERE dzi_job_id = <job>), not via ON DELETE CASCADE.
        dzi_job_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // Chart thumbnail link. A plain indexed link, NOT a FK: same reason as
        // dzi_job_id — the asset is created before the thumbnail URL is written
        // back to social_charts. Cleanup is handled explicitly by the host.
        social_chart_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // Chart-job artifact link. A plain indexed link, NOT a FK: chart-job
        // artifacts are written by the worker BEFORE the job's asset rows are
        // linked (worker has no browser session). Cleanup is handled explicitly
        // by the chart-jobs destroy endpoint (delete assets WHERE chart_job_id = <job>).
        chart_job_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // Content Bundle artifact link. A plain indexed link: assets are
        // finalized through the gallery before/after worker registration.
        content_bundle_job_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // News-job artifact link (News Agent family, separate from chart). A plain
        // indexed link, NOT a FK: news artifacts are written by the worker BEFORE
        // the job's asset rows are linked. Cleanup is handled explicitly by the
        // news-jobs destroy endpoint and by the JOB_FAMILIES project cascade.
        news_job_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // Video-job artifact link (video family, separate from news/chart). A plain
        // indexed link, NOT a FK, for the same reason as news_job_id: the worker
        // writes the artifact before the job's asset rows are linked. Cleanup is
        // explicit (video-jobs destroy endpoint and the JOB_FAMILIES project cascade).
        video_job_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // Plain indexed link to social_ai_chart_projects (NOT a FK, same reasoning
        // as chart_job_id). Lets project-scoped gallery, direct project uploads and
        // the "clear project artifacts" action target rows by project_id directly.
        project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        tag_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'tags.id', setNullDelete: true},
        tag_slug: {type: 'string', maxlength: 191, nullable: true, index: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        '@@INDEXES@@': [
            ['owner_scope', 'user_id', 'created_at'],
            ['owner_scope', 'group_id', 'created_at'],
            ['job_id', 'created_at']
        ],
        // Idempotency key for chart-job artifact uploads. Created by
        // 2026-08-07-00-00-03-add-chart-job-assets-unique-key.js, which init()
        // never runs, so a fresh DB would have no such constraint at all.
        // Same for news jobs (2026-09-29-00-00-03-add-news-job-assets-unique-key.js).
        '@@UNIQUE_CONSTRAINTS@@': [
            ['chart_job_id', 'storage_key_hash'],
            ['news_job_id', 'storage_key_hash'],
            // 2026-11-25-00-00-04-add-video-job-assets-unique-key.js (default knex name,
            // so a fresh DB and a migrated DB carry the same index name).
            ['video_job_id', 'storage_key_hash']
        ]
    },

    // 図解動画の BGM（テナント共通）。曲は social_media_assets の行（owner_scope 'bgm'）、ここは曲の情報。
    // front docs/planning/explainer-bgm-assets-plan.md。migration: 2026-12-06-00-00-00-add-social-bgm-tracks-table.js
    social_bgm_tracks: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        // 1 曲に 1 行。曲（行）を消すと情報も消える。
        asset_id: {type: 'string', maxlength: 24, nullable: false, unique: true, references: 'social_media_assets.id', cascadeDelete: true},
        title: {type: 'string', maxlength: 191, nullable: true},
        author: {type: 'string', maxlength: 191, nullable: true},
        source_url: {type: 'string', maxlength: 2000, nullable: true},
        license: {type: 'string', maxlength: 2000, nullable: true},
        credit_required: {type: 'boolean', nullable: true},
        checked_at: {type: 'string', maxlength: 10, nullable: true},
        seconds: {type: 'float', nullable: true},
        lufs: {type: 'float', nullable: true},
        // 上げた人（記録だけ。人を消しても曲は残すので外部キーにしない）
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },
    // 領収書（システム共通）。1 行 = 1 枚。画像は social_media_assets の行で asset_id は一意。
    // migration: 2026-12-02-00-00-00-add-social-receipts-table.js
    social_receipts: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        // 画像を消しても確定した行は残す（会計の証拠）。asset_id は null になる。
        asset_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_media_assets.id', setNullDelete: true},
        // 1 枚の写真の中の何件目か（0 から）。帳面に何枚も貼った写真を 1 件ずつの行にする。
        // migration: 2026-12-25-00-00-00-add-social-receipts-item-index.js
        item_index: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // 出金（expense・領収書）か入金（income・入金伝票や自治会が出した領収書）か。出納帳に渡すときの kind。
        // migration: 2026-12-25-01-00-00-add-social-receipts-direction.js
        direction: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'expense', validations: {isIn: [['expense', 'income']]}},
        // 写真の中身の SHA-256（64 桁）。同じ写真を別の asset で 2 回送らないための照合。
        // 1 枚の写真から何行も作る（item_index）ので一意にはしない。
        // migration: 2026-12-27-00-00-00-add-social-receipts-photo-hash.js
        photo_sha256: {type: 'string', maxlength: 64, nullable: true, index: true},
        status: {type: 'string', maxlength: 32, nullable: false, defaultTo: 'uploaded', index: true},
        doc_date: {type: 'string', maxlength: 10, nullable: true, index: true},
        payee: {type: 'string', maxlength: 500, nullable: true},
        amount: {type: 'integer', nullable: true},
        tax_amount: {type: 'integer', nullable: true},
        tax_kind: {type: 'string', maxlength: 16, nullable: true},
        tax_inclusive: {type: 'boolean', nullable: true},
        category: {type: 'string', maxlength: 24, nullable: true, index: true},
        memo: {type: 'string', maxlength: 1000, nullable: true},
        confidence: {type: 'float', nullable: true},
        extract_error: {type: 'string', maxlength: 32, nullable: true},
        raw_json: {type: 'text', maxlength: 1000000, nullable: true},
        source: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'ai'},
        // 退職などで人が消えても領収書は残す。created_by_user_id は null になる。
        created_by_user_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'users.id', setNullDelete: true},
        confirmed_by_kind: {type: 'string', maxlength: 16, nullable: true},
        confirmed_by_id: {type: 'string', maxlength: 24, nullable: true},
        confirmed_at: {type: 'dateTime', nullable: true},
        reversal_of: {type: 'string', maxlength: 24, nullable: true, index: true},
        reversed_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['status', 'doc_date'],
            ['doc_date', 'created_at'],
            ['category', 'doc_date']
        ],
        '@@UNIQUE_CONSTRAINTS@@': [
            ['asset_id', 'item_index']
        ]
    },

    // 顧客のひな型 Excel の対応表（1 テナント 1 行。計画 4.3・段階 4b）。
    // ひな型の本体は gallery（social_media_assets）に置き、ここは指すだけ。singleton の UNIQUE で 1 行しか作れない。
    social_receipt_templates: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        singleton: {type: 'integer', nullable: false, defaultTo: 1},
        format_json: {type: 'text', maxlength: 1000000, fieldtype: 'medium', nullable: false},
        template_asset_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_media_assets.id', setNullDelete: true},
        updated_by_user_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'users.id', setNullDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['singleton']
        ]
    },

    social_ai_receipt_jobs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        // queued → running → completed / failed。取り消しは queued だけ cancelled。
        status: {type: 'string', maxlength: 32, nullable: false, defaultTo: 'queued', index: true},
        // 読む social_receipts.id の配列（JSON の文字列。20 枚まで）。
        receipt_ids: {type: 'text', maxlength: 1000000, nullable: false},
        total: {type: 'integer', nullable: false, defaultTo: 0},
        done: {type: 'integer', nullable: false, defaultTo: 0},
        needs_review: {type: 'integer', nullable: false, defaultTo: 0},
        failed: {type: 'integer', nullable: false, defaultTo: 0},
        // 読めなかった理由の種類だけ（vision / timeout / fetch / unknown）。
        error: {type: 'string', maxlength: 50, nullable: true},
        // 枚ごとの結果（JSON の文字列。10.5 の extract と同じ形）。
        result: {type: 'text', maxlength: 1000000, nullable: true},
        // 退職などで人が消えてもジョブの記録は残す。user_id は null になる。
        user_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'users.id', setNullDelete: true},
        updated_by: {type: 'string', maxlength: 24, nullable: false},
        // そのジョブを持っている worker（fencing）。取り直したら上書きする。
        claim_worker_id: {type: 'string', maxlength: 100, nullable: true},
        claim_expires_at: {type: 'dateTime', nullable: true},
        started_at: {type: 'dateTime', nullable: true},
        finished_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['status', 'created_at'],
            ['user_id', 'created_at']
        ]
    },

    // 出納帳（全テナント共通。段階 5d-1 で jichitai_* から広げた）。
    // 列の形は旧 jichitai_ledger_* と同じ（旧表は 5d-3 で削除）。migration: 2026-12-03-00-00-00-add-social-ledger-tables.js
    social_ledger_accounts: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 100, nullable: false},
        fiscal_year: {type: 'integer', nullable: false, index: true},
        sort_order: {type: 'integer', nullable: false, defaultTo: 0},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['name', 'fiscal_year']
        ]
    },

    social_ledger_fiscal_years: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        fiscal_year: {type: 'integer', nullable: false, index: true},
        start_month: {type: 'integer', nullable: false, defaultTo: 4},
        opening_balance: {type: 'integer', nullable: false, defaultTo: 0},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['fiscal_year']
        ]
    },

    social_ledger_entries: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        fiscal_year: {type: 'integer', nullable: false},
        entry_date: {type: 'string', maxlength: 10, nullable: false, index: true},
        // expense（支出）| income（収入）。
        kind: {type: 'string', maxlength: 16, nullable: false},
        // 科目を消しても行は残す（会計の証拠）。account_id は null になる。
        account_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_ledger_accounts.id', setNullDelete: true},
        // 行事（花火大会・盆踊りなど）。任意。
        event: {type: 'string', maxlength: 100, nullable: true},
        amount: {type: 'integer', nullable: false},
        memo: {type: 'string', maxlength: 500, nullable: true},
        // 渡した領収書。一意で、同じ領収書を二重に渡さない。
        receipt_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_receipts.id', setNullDelete: true},
        // receipt（領収書から）| manual（手で入れた）。
        source: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'manual'},
        created_by: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true},
        updated_by: {type: 'string', maxlength: 24, nullable: false},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['fiscal_year', 'entry_date'],
            ['account_id', 'entry_date'],
            ['event', 'entry_date']
        ],
        '@@UNIQUE_CONSTRAINTS@@': [
            ['receipt_id']
        ]
    },

    social_ai_conversations: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'users.id', setNullDelete: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_groups.id', cascadeDelete: true},
        project_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_ai_projects.id', cascadeDelete: true},
        message_sequence: {type: 'integer', nullable: false, defaultTo: 0},
        title: {type: 'string', maxlength: 500, nullable: true},
        provider: {type: 'string', maxlength: 50, nullable: true, index: true},
        model: {type: 'string', maxlength: 191, nullable: true},
        response_mode: {type: 'string', maxlength: 50, nullable: true},
        visibility: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'private', index: true},
        is_pinned: {type: 'bool', nullable: false, defaultTo: false},
        is_marked: {type: 'bool', nullable: false, defaultTo: false},
        created_at: {type: 'dateTime', nullable: false, index: true},
        updated_at: {type: 'dateTime', nullable: false, index: true},
        '@@INDEXES@@': [
            ['user_id', 'group_id', 'updated_at'],
            ['project_id', 'updated_at']
        ]
    },

    social_ai_messages: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        conversation_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_ai_conversations.id', cascadeDelete: true},
        user_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'users.id', setNullDelete: true},
        client_message_id: {type: 'string', maxlength: 191, nullable: true},
        sequence: {type: 'integer', nullable: true},
        role: {type: 'string', maxlength: 20, nullable: false, index: true},
        content: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: false},
        created_at: {type: 'dateTime', nullable: false, index: true},
        '@@INDEXES@@': [
            ['conversation_id', 'created_at'],
            ['conversation_id', 'sequence']
        ],
        '@@UNIQUE_CONSTRAINTS@@': [
            ['conversation_id', 'client_message_id']
        ]
    },

    social_ai_usages: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        conversation_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_ai_conversations.id', cascadeDelete: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'users.id', cascadeDelete: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_groups.id', cascadeDelete: true},
        provider: {type: 'string', maxlength: 50, nullable: true, index: true},
        model: {type: 'string', maxlength: 191, nullable: true},
        prompt_tokens: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        completion_tokens: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        total_tokens: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        cost_usd_micros: {type: 'bigInteger', nullable: false, unsigned: true, defaultTo: 0},
        currency: {type: 'string', maxlength: 10, nullable: false, defaultTo: 'USD'},
        usage_source: {type: 'string', maxlength: 32, nullable: true, index: true},
        created_at: {type: 'dateTime', nullable: false, index: true},
        '@@INDEXES@@': [
            ['user_id', 'group_id', 'created_at'],
            ['provider', 'model', 'created_at']
        ]
    },

    social_ai_devices: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'users.id', cascadeDelete: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_groups.id', cascadeDelete: true},
        device_type: {type: 'string', maxlength: 24, nullable: false, index: true},
        device_key: {type: 'string', maxlength: 2000, nullable: false},
        device_key_hash: {type: 'string', maxlength: 64, nullable: true},
        locale: {type: 'string', maxlength: 16, nullable: true},
        timezone: {type: 'string', maxlength: 64, nullable: true},
        push_subscription: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        enabled: {type: 'bool', nullable: false, defaultTo: true, index: true},
        created_at: {type: 'dateTime', nullable: false, index: true},
        updated_at: {type: 'dateTime', nullable: false, index: true},
        '@@INDEXES@@': [
            ['user_id', 'enabled'],
            ['group_id', 'enabled', 'updated_at']
        ],
        '@@UNIQUE_CONSTRAINTS@@': [
            ['user_id', 'device_key_hash']
        ]
    },

    social_ai_sms_logs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'users.id', cascadeDelete: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_groups.id', cascadeDelete: true},
        phone_hash: {type: 'string', maxlength: 128, nullable: false},
        phone_last4: {type: 'string', maxlength: 8, nullable: true},
        message: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        message_category: {type: 'string', maxlength: 32, nullable: true},
        provider: {type: 'string', maxlength: 32, nullable: false, index: true},
        message_id: {type: 'string', maxlength: 128, nullable: true},
        status: {type: 'string', maxlength: 24, nullable: false, index: true},
        error: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        region: {type: 'string', maxlength: 64, nullable: true},
        sender_id: {type: 'string', maxlength: 128, nullable: true},
        sms_type: {type: 'string', maxlength: 32, nullable: true},
        created_at: {type: 'dateTime', nullable: false, index: true},
        updated_at: {type: 'dateTime', nullable: false, index: true},
        '@@INDEXES@@': [
            ['user_id', 'created_at'],
            ['status', 'created_at'],
            ['provider', 'created_at']
        ]
    },

    social_ai_user_phones: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'users.id', cascadeDelete: true},
        phone_e164: {type: 'string', maxlength: 32, nullable: false},
        phone_hash: {type: 'string', maxlength: 128, nullable: false},
        phone_last4: {type: 'string', maxlength: 8, nullable: true},
        status: {type: 'string', maxlength: 24, nullable: false, defaultTo: 'pending', index: true},
        verification_code_hash: {type: 'string', maxlength: 128, nullable: true},
        code_expires_at: {type: 'dateTime', nullable: true},
        verified_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false, index: true},
        updated_at: {type: 'dateTime', nullable: false, index: true},
        '@@INDEXES@@': [
            ['user_id', 'phone_hash'],
            ['status', 'updated_at']
        ]
    },

    social_ai_agent_settings: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'users.id', cascadeDelete: true, unique: true},
        settings_json: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: false},
        created_at: {type: 'dateTime', nullable: false, index: true},
        updated_at: {type: 'dateTime', nullable: false, index: true}
    },

    // 202601 add custom social tables end
    social_ai_media_jobs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        job_type: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'media_translation'},
        user_id: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true, index: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, references: 'social_groups.id', setNullDelete: true},
        visibility: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'private'},
        scope_type: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'user'},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'queued', index: true},
        progress: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        priority: {type: 'integer', nullable: false, defaultTo: 0},
        mode: {type: 'string', maxlength: 50, nullable: false},
        source_lang: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'auto'},
        target_lang: {type: 'string', maxlength: 50, nullable: false},
        stt_model: {type: 'string', maxlength: 191, nullable: true},
        translation_model: {type: 'string', maxlength: 191, nullable: true},
        tts_model: {type: 'string', maxlength: 191, nullable: true},
        tts_voice: {type: 'string', maxlength: 191, nullable: true},
        tts_tone: {type: 'string', maxlength: 191, nullable: true},
        subtitle_render: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'soft'},
        output_playback_speed: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'normal'},
        input_asset_url: {type: 'string', maxlength: 2000, nullable: false},
        input_file_name: {type: 'string', maxlength: 255, nullable: true},
        settings_json: {type: 'text', nullable: false},
        artifacts_json: {type: 'text', nullable: false},
        artifact_manifest_json: {type: 'text', nullable: true},
        error_code: {type: 'string', maxlength: 100, nullable: true},
        error_message: {type: 'text', nullable: true},
        claim_worker_id: {type: 'string', maxlength: 191, nullable: true},
        claim_expires_at: {type: 'dateTime', nullable: true},
        retry_count: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        started_at: {type: 'dateTime', nullable: true},
        completed_at: {type: 'dateTime', nullable: true},
        canceled_at: {type: 'dateTime', nullable: true},
        // Generic project container (plain indexed, NOT a FK — cascade handled
        // explicitly by the project destroy endpoint).
        project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // media_avatar jobs count in the monthly video budget like video jobs
        // (api/endpoints/utils/video-job-budget.js). Translations leave them
        // empty (no cost_month = counted in no month).
        cost_month: {type: 'string', maxlength: 7, nullable: true, index: true},
        cost_estimate_micros: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        cost_reserved_micros: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        cost_actual_micros: {type: 'integer', nullable: true, unsigned: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        '@@INDEXES@@': [
            ['user_id', 'status'],
            ['group_id', 'status'],
            ['user_id', 'updated_at'],
            ['group_id', 'updated_at'],
            ['status', 'claim_expires_at']
        ]

    },

    // MCP Content Automation job. The manifest and ordered steps are the
    // durable orchestration contract; Posts remain the canonical content.
    social_ai_content_bundle_jobs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        type: {type: 'string', maxlength: 100, nullable: false, defaultTo: 'content-bundle'},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'queued'},
        progress: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        current_step_id: {type: 'string', maxlength: 191, nullable: true},
        status_message: {type: 'string', maxlength: 500, nullable: true},
        steps: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        manifest: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: false},
        result: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        artifacts: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        error_code: {type: 'string', maxlength: 100, nullable: true},
        error_message: {type: 'text', nullable: true},
        project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        user_id: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true, index: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, references: 'social_groups.id', setNullDelete: true},
        scope_type: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'user'},
        claim_worker_id: {type: 'string', maxlength: 191, nullable: true},
        claim_expires_at: {type: 'dateTime', nullable: true},
        retry_count: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        started_at: {type: 'dateTime', nullable: true},
        completed_at: {type: 'dateTime', nullable: true},
        '@@INDEXES@@': [
            ['status'],
            ['project_id', 'status'],
            ['user_id', 'status'],
            ['status', 'claim_expires_at']
        ]
    },

    estate_properties: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},

        // Status and classification
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'draft', validations: {isIn: [['published', 'draft', 'working', 'contracted', 'booked', 'invalid']]}},
        property_type: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'sale', validations: {isIn: [['sale', 'rent', 'investment']]}},

        // Pricing
        price_sale: {type: 'bigInteger', nullable: true},
        price_rent_monthly: {type: 'bigInteger', nullable: true},
        price_deposit: {type: 'bigInteger', nullable: true},
        price_key_money: {type: 'bigInteger', nullable: true},
        price_management_fee: {type: 'bigInteger', nullable: true},
        price_maintenance_fee: {type: 'bigInteger', nullable: true},
        price_other_fees: {type: 'text', maxlength: 2000, nullable: true},

        // Property specs
        floor_plan: {type: 'string', maxlength: 50, nullable: true},
        floor_area: {type: 'string', maxlength: 50, nullable: true},
        land_area: {type: 'string', maxlength: 50, nullable: true},
        building_area: {type: 'string', maxlength: 50, nullable: true},
        year_built: {type: 'string', maxlength: 20, nullable: true},
        floors_total: {type: 'integer', nullable: true},
        floor_number: {type: 'integer', nullable: true},
        layout_description: {type: 'text', maxlength: 2000, nullable: true},

        // Location
        address: {type: 'string', maxlength: 500, nullable: true},
        city: {type: 'string', maxlength: 100, nullable: true},
        ward: {type: 'string', maxlength: 100, nullable: true},
        prefecture: {type: 'string', maxlength: 50, nullable: true},
        postal_code: {type: 'string', maxlength: 20, nullable: true},
        latitude: {type: 'float', nullable: true},
        longitude: {type: 'float', nullable: true},

        // Transport
        transport_info: {type: 'text', maxlength: 5000, nullable: true},
        nearest_station: {type: 'string', maxlength: 200, nullable: true},

        // Building details
        total_units: {type: 'integer', nullable: true},
        structure: {type: 'string', maxlength: 100, nullable: true},
        direction: {type: 'string', maxlength: 50, nullable: true},
        parking_info: {type: 'string', maxlength: 500, nullable: true},
        pets_allowed: {type: 'bool', nullable: true, defaultTo: false},

        // Investment
        expected_yield: {type: 'float', nullable: true},
        current_yield: {type: 'float', nullable: true},
        expected_rent: {type: 'integer', nullable: true},

        // Features (JSON array)
        features: {type: 'text', maxlength: 5000, nullable: true},

        // REINS-specific fields
        building_name: {type: 'string', maxlength: 500, nullable: true},
        management_company: {type: 'string', maxlength: 500, nullable: true},
        current_rent: {type: 'bigInteger', nullable: true},
        price_valuation: {type: 'bigInteger', nullable: true},
        registration_date: {type: 'string', maxlength: 50, nullable: true},
        expiry_date: {type: 'string', maxlength: 50, nullable: true},
        land_leasehold: {type: 'string', maxlength: 50, nullable: true},
        fixtures_and_fittings: {type: 'text', maxlength: 16777215, fieldtype: 'medium', nullable: true},
        reins_listing_number: {type: 'string', maxlength: 100, nullable: true, index: true},
        internal_inquiry_id: {type: 'string', maxlength: 100, nullable: true, index: true},
        registrant_notes: {type: 'text', maxlength: 5000, nullable: true},

        // Source tracking fields (used by ghostWriter.ts registration pipeline)
        source: {type: 'string', maxlength: 50, nullable: true, index: true},
        source_company: {type: 'string', maxlength: 500, nullable: true},
        source_url: {type: 'text', maxlength: 65535, nullable: true},
        source_pdf_url: {type: 'text', maxlength: 65535, nullable: true},
        source_id: {type: 'string', maxlength: 200, nullable: true},
        registered_by: {type: 'string', maxlength: 50, nullable: true},

        // Metadata
        featured: {type: 'bool', nullable: true, defaultTo: false},
        sort_order: {type: 'integer', nullable: true, defaultTo: 0},

        // Group access control
        group_id: {type: 'string', maxlength: 24, nullable: true},

        // Neighborhood / MLIT data
        google_map_url: {type: 'text', maxlength: 65535, nullable: true},
        google_3d_url: {type: 'text', maxlength: 65535, nullable: true},
        google_places_data: {type: 'text', maxlength: 16777215, fieldtype: 'medium', nullable: true},
        mlit_summary_data: {type: 'text', maxlength: 16777215, fieldtype: 'medium', nullable: true},
        street_view_url: {type: 'text', maxlength: 65535, nullable: true},
        hazard_map_url: {type: 'text', maxlength: 65535, nullable: true},
        nearby_stores: {type: 'text', maxlength: 5000, nullable: true},
        nearby_hospitals: {type: 'text', maxlength: 5000, nullable: true},
        nearby_schools: {type: 'text', maxlength: 5000, nullable: true},
        nearby_parks: {type: 'text', maxlength: 5000, nullable: true},
        elementary_school_info: {type: 'text', maxlength: 5000, nullable: true},
        junior_school_info: {type: 'text', maxlength: 5000, nullable: true},
        school_info: {type: 'text', maxlength: 5000, nullable: true},
        preschool_info: {type: 'text', maxlength: 5000, nullable: true},
        liquefaction_info: {type: 'text', maxlength: 5000, nullable: true},
        flood_inundation_info: {type: 'text', maxlength: 5000, nullable: true},
        storm_surge_info: {type: 'text', maxlength: 5000, nullable: true},
        tsunami_info: {type: 'text', maxlength: 5000, nullable: true},
        landslide_warning_info: {type: 'text', maxlength: 5000, nullable: true},
        disaster_hazard_area_info: {type: 'text', maxlength: 5000, nullable: true},
        large_scale_fill_info: {type: 'text', maxlength: 5000, nullable: true},
        landslide_prevention_info: {type: 'text', maxlength: 5000, nullable: true},
        steep_slope_info: {type: 'text', maxlength: 5000, nullable: true},
        building_auto_lock: {type: 'bool', nullable: true, defaultTo: false},
        building_manager: {type: 'string', maxlength: 100, nullable: true},
        mlit_data: {type: 'text', maxlength: 16777215, fieldtype: 'medium', nullable: true},
        // Timestamps
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        updated_by: {type: 'string', maxlength: 24, nullable: true},
        '@@INDEXES@@': [
            ['status'],
            ['property_type'],
            ['group_id'],
            ['featured']
        ]
    },

    estate_property_search_index: {
        property_id: {type: 'string', maxlength: 24, nullable: false, primary: true, references: 'estate_properties.id'},
        searchable_text: {type: 'text', maxlength: 65535, nullable: true},
        normalized_text: {type: 'text', maxlength: 65535, nullable: true},
        address_text: {type: 'text', maxlength: 10000, nullable: true},
        station_text: {type: 'text', maxlength: 10000, nullable: true},
        line_text: {type: 'text', maxlength: 10000, nullable: true},
        tag_text: {type: 'text', maxlength: 10000, nullable: true},
        feature_text: {type: 'text', maxlength: 10000, nullable: true},
        equipment_text: {type: 'text', maxlength: 10000, nullable: true},
        surrounding_text: {type: 'text', maxlength: 20000, nullable: true},
        hazard_text: {type: 'text', maxlength: 20000, nullable: true},
        mlit_text: {type: 'text', maxlength: 65535, nullable: true},
        property_type: {type: 'string', maxlength: 50, nullable: true},
        transaction_type: {type: 'string', maxlength: 50, nullable: true},
        source_type: {type: 'string', maxlength: 50, nullable: true},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'draft'},
        featured: {type: 'bool', nullable: false, defaultTo: false},
        prefecture: {type: 'string', maxlength: 50, nullable: true},
        city: {type: 'string', maxlength: 100, nullable: true},
        ward: {type: 'string', maxlength: 100, nullable: true},
        town: {type: 'string', maxlength: 200, nullable: true},
        latitude: {type: 'float', nullable: true},
        longitude: {type: 'float', nullable: true},
        price_search_num: {type: 'bigInteger', nullable: true},
        price_sale_num: {type: 'bigInteger', nullable: true},
        price_rent_monthly_num: {type: 'bigInteger', nullable: true},
        total_monthly_cost_num: {type: 'bigInteger', nullable: true},
        management_fee_num: {type: 'bigInteger', nullable: true},
        repair_reserve_fee_num: {type: 'bigInteger', nullable: true},
        deposit_num: {type: 'bigInteger', nullable: true},
        key_money_num: {type: 'bigInteger', nullable: true},
        expected_rent_num: {type: 'bigInteger', nullable: true},
        current_rent_num: {type: 'bigInteger', nullable: true},
        expected_yield_num: {type: 'float', nullable: true},
        current_yield_num: {type: 'float', nullable: true},
        floor_area_sqm_num: {type: 'float', nullable: true},
        land_area_sqm_num: {type: 'float', nullable: true},
        building_area_sqm_num: {type: 'float', nullable: true},
        balcony_area_sqm_num: {type: 'float', nullable: true},
        layout_text: {type: 'string', maxlength: 100, nullable: true},
        room_count_num: {type: 'integer', nullable: true},
        ldk_count_num: {type: 'integer', nullable: true},
        floor_number_num: {type: 'integer', nullable: true},
        floors_total_num: {type: 'integer', nullable: true},
        total_units_num: {type: 'integer', nullable: true},
        year_built_num: {type: 'integer', nullable: true},
        building_age_num: {type: 'integer', nullable: true},
        structure_text: {type: 'string', maxlength: 100, nullable: true},
        direction_text: {type: 'string', maxlength: 50, nullable: true},
        nearest_station_name: {type: 'string', maxlength: 200, nullable: true},
        nearest_line_name: {type: 'string', maxlength: 200, nullable: true},
        nearest_station_walk_minutes_num: {type: 'integer', nullable: true},
        station_count_num: {type: 'integer', nullable: true},
        line_count_num: {type: 'integer', nullable: true},
        media_count_num: {type: 'integer', nullable: false, defaultTo: 0},
        has_building_image: {type: 'bool', nullable: true},
        has_floor_plan_image: {type: 'bool', nullable: true},
        has_room_image: {type: 'bool', nullable: true},
        has_map_image: {type: 'bool', nullable: true},
        has_video: {type: 'bool', nullable: true},
        has_panorama: {type: 'bool', nullable: true},
        has_pet_allowed: {type: 'bool', nullable: true},
        has_parking: {type: 'bool', nullable: true},
        has_bicycle_parking: {type: 'bool', nullable: true},
        has_bike_parking: {type: 'bool', nullable: true},
        has_auto_lock: {type: 'bool', nullable: true},
        has_elevator: {type: 'bool', nullable: true},
        has_delivery_box: {type: 'bool', nullable: true},
        has_bath_toilet_separate: {type: 'bool', nullable: true},
        has_independent_washstand: {type: 'bool', nullable: true},
        has_indoor_washer_space: {type: 'bool', nullable: true},
        has_aircon: {type: 'bool', nullable: true},
        has_floor_heating: {type: 'bool', nullable: true},
        has_reheating_bath: {type: 'bool', nullable: true},
        has_bathroom_dryer: {type: 'bool', nullable: true},
        has_system_kitchen: {type: 'bool', nullable: true},
        has_renovated: {type: 'bool', nullable: true},
        has_reformed: {type: 'bool', nullable: true},
        has_furniture: {type: 'bool', nullable: true},
        has_internet_free: {type: 'bool', nullable: true},
        is_corner_room: {type: 'bool', nullable: true},
        is_top_floor: {type: 'bool', nullable: true},
        is_south_facing: {type: 'bool', nullable: true},
        is_new_earthquake_standard: {type: 'bool', nullable: true},
        is_investment_property: {type: 'bool', nullable: true},
        zoning_text: {type: 'string', maxlength: 200, nullable: true},
        building_coverage_ratio_num: {type: 'float', nullable: true},
        floor_area_ratio_num: {type: 'float', nullable: true},
        hazard_risk_text: {type: 'text', maxlength: 10000, nullable: true},
        parse_warnings_json: {type: 'text', maxlength: 10000, nullable: true},
        source_updated_at: {type: 'dateTime', nullable: true},
        indexed_at: {type: 'dateTime', nullable: false},
        // The sort/filter composites (price×area, rent×area, area×price,
        // age×price, featured) remain in migrations/hooks/init/after.js because
        // their short names and repair behavior are mirrored by existing
        // migrations and verification logic. Moving them requires a coordinated
        // migration change.
        '@@INDEXES@@': [
            ['status', 'property_type'],
            ['city', 'ward']
        ]
    },

    estate_property_search_index_i18n: {
        property_id: {type: 'string', maxlength: 24, nullable: false, references: 'estate_properties.id'},
        locale: {type: 'string', maxlength: 10, nullable: false},
        searchable_text: {type: 'text', maxlength: 65535, nullable: true},
        normalized_text: {type: 'text', maxlength: 65535, nullable: true},
        title_text: {type: 'text', maxlength: 10000, nullable: true},
        translation_text: {type: 'text', maxlength: 65535, nullable: true},
        indexed_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['property_id', 'locale']
        ],
        '@@UNIQUE_CONSTRAINTS@@': [
            ['property_id', 'locale']
        ]
    },

    estate_property_station_index: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        property_id: {type: 'string', maxlength: 24, nullable: false, references: 'estate_properties.id'},
        station_name: {type: 'string', maxlength: 200, nullable: true, index: true},
        railway_line: {type: 'string', maxlength: 200, nullable: true, index: true},
        walk_minutes: {type: 'integer', nullable: true, index: true},
        bus_minutes: {type: 'integer', nullable: true},
        bus_stop_name: {type: 'string', maxlength: 200, nullable: true},
        sort_order: {type: 'integer', nullable: true, defaultTo: 0},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        // The (railway_line, station_name, walk_minutes) and
        // (walk_minutes, property_id) composites are NOT declared here — see
        // estate_property_search_index above for why. They are created in
        // migrations/hooks/init/after.js as idx_esti_line_station_walk and
        // idx_esti_walk_property.
        '@@INDEXES@@': [
            ['property_id', 'walk_minutes'],
            ['station_name', 'walk_minutes'],
            ['railway_line', 'walk_minutes']
        ]
    },

    estate_search_index_meta: {
        key: {type: 'string', maxlength: 191, nullable: false, primary: true},
        value: {type: 'text', maxlength: 10000, nullable: true},
        updated_at: {type: 'dateTime', nullable: false}
    },

    estate_property_posts: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        property_id: {type: 'string', maxlength: 24, nullable: false, references: 'estate_properties.id'},
        post_id: {type: 'string', maxlength: 24, nullable: false, references: 'posts.id'},
        locale: {type: 'string', maxlength: 10, nullable: false, defaultTo: 'ja'},
        sort_order: {type: 'integer', nullable: true, defaultTo: 0},
        is_primary: {type: 'bool', nullable: true, defaultTo: false},
        created_at: {type: 'dateTime', nullable: false},
        // UNIQUE, not a plain index: created by
        // 2026-05-11-00-00-07-add-estate-unique-constraints.js, which init()
        // never runs. As a plain @@INDEXES@@ entry a fresh DB would silently
        // lose the constraint and allow duplicate rows.
        '@@UNIQUE_CONSTRAINTS@@': [
            ['property_id', 'post_id', 'locale']
        ]
    },

    estate_property_tags: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        property_id: {type: 'string', maxlength: 24, nullable: false, references: 'estate_properties.id'},
        tag_id: {type: 'string', maxlength: 24, nullable: false, references: 'tags.id'},
        created_at: {type: 'dateTime', nullable: false},
        // See estate_property_posts above.
        '@@UNIQUE_CONSTRAINTS@@': [
            ['property_id', 'tag_id']
        ]
    },

    estate_property_media: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        property_id: {type: 'string', maxlength: 24, nullable: false, references: 'estate_properties.id'},
        media_id: {type: 'string', maxlength: 24, nullable: false, references: 'social_media_assets.id'},
        media_type: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'image'},
        sort_order: {type: 'integer', nullable: true, defaultTo: 0},
        caption: {type: 'string', maxlength: 500, nullable: true},
        is_primary: {type: 'bool', nullable: true, defaultTo: false},
        is_selected: {type: 'bool', nullable: true, defaultTo: false},
        created_at: {type: 'dateTime', nullable: false},
        // See estate_property_posts above.
        '@@UNIQUE_CONSTRAINTS@@': [
            ['property_id', 'media_id', 'media_type']
        ]
    },

    estate_property_staff: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        property_id: {type: 'string', maxlength: 24, nullable: false, references: 'estate_properties.id'},
        user_id: {type: 'string', maxlength: 24, nullable: false, references: 'users.id'},
        role: {type: 'string', maxlength: 100, nullable: true, defaultTo: '担当者'},
        sort_order: {type: 'integer', nullable: true, defaultTo: 0},
        is_primary: {type: 'bool', nullable: true, defaultTo: false},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        '@@INDEXES@@': [
            ['property_id', 'user_id']
        ]
    },

    estate_inquiries: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        property_id: {type: 'string', maxlength: 24, nullable: true, references: 'estate_properties.id'},
        name: {type: 'string', maxlength: 200, nullable: false},
        email: {type: 'string', maxlength: 254, nullable: false},
        phone: {type: 'string', maxlength: 50, nullable: true},
        message: {type: 'text', maxlength: 10000, nullable: true},
        inquiry_type: {type: 'string', maxlength: 50, nullable: true, defaultTo: 'general'},
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'unread'},
        reference_code: {type: 'string', maxlength: 20, nullable: true, unique: true},
        referrer_url: {type: 'string', maxlength: 2000, nullable: true},
        metadata: {type: 'text', maxlength: 10000, nullable: true},
        user_agent: {type: 'string', maxlength: 500, nullable: true},
        ip_address: {type: 'string', maxlength: 45, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        '@@INDEXES@@': [
            ['status'],
            ['property_id']
        ]
    },

    estate_inquiry_properties: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        inquiry_id: {type: 'string', maxlength: 24, nullable: false, references: 'estate_inquiries.id', cascadeDelete: true},
        property_id: {type: 'string', maxlength: 24, nullable: true, references: 'estate_properties.id', setNullDelete: true},
        internal_inquiry_id: {type: 'string', maxlength: 100, nullable: true},
        property_name: {type: 'string', maxlength: 500, nullable: true},
        address: {type: 'string', maxlength: 1000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['inquiry_id'],
            ['property_id']
        ]
    },

    estate_settings: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        key: {type: 'string', maxlength: 200, nullable: false, unique: true},
        value: {type: 'text', maxlength: 10000, nullable: true},
        type: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'string'},
        description: {type: 'string', maxlength: 500, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },

    estate_dictionary_terms: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        source: {type: 'string', maxlength: 500, nullable: false, unique: true},
        ja: {type: 'string', maxlength: 1000, nullable: false},
        en: {type: 'string', maxlength: 1000, nullable: false},
        zh: {type: 'string', maxlength: 1000, nullable: false},
        category: {type: 'string', maxlength: 100, nullable: false, defaultTo: '共通'},
        notes: {type: 'text', maxlength: 5000, nullable: true},
        sort_order: {type: 'integer', nullable: true, defaultTo: 0},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true}
    },

    social_ai_dzi_jobs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true, index: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, references: 'social_groups.id', setNullDelete: true},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'queued'},
        is_public: {type: 'bool', nullable: false, defaultTo: false, index: true},
        progress: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        source_path: {type: 'string', maxlength: 2000, nullable: false},
        source_name: {type: 'string', maxlength: 500, nullable: true},
        publication_name: {type: 'string', maxlength: 500, nullable: false},
        edition: {type: 'string', maxlength: 500, nullable: false},
        // Desk links into the tag vocabulary (Ghost tags.id): medium_id is a
        // classification:"medium" tag, face_id a "face" tag — one DZI job is one
        // scanned page (面). Plain columns, no FK/index: the display strings above
        // are authoritative snapshots and a missing tag must never block job
        // creation. E-book jobs leave both NULL.
        medium_id: {type: 'string', maxlength: 24, nullable: true},
        face_id: {type: 'string', maxlength: 24, nullable: true},
        // Publication day of the scanned edition (posts.published_at semantics):
        // set on create (backdating) or filled by publish when still unset;
        // legacy/e-book NULLs fall back to completed_at for display and ordering.
        published_at: {type: 'dateTime', nullable: true},
        pages: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        preview_url: {type: 'string', maxlength: 2000, nullable: true},
        error: {type: 'string', maxlength: 2000, nullable: true},
        claim_worker_id: {type: 'string', maxlength: 191, nullable: true},
        claim_expires_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        started_at: {type: 'dateTime', nullable: true},
        completed_at: {type: 'dateTime', nullable: true},
        // 思い出アルバムの PDF から自動で作った DZI（front docs/planning/memory-album-plan.md §13・PR 8）。
        // source_path は album-pdf:<pdf_key>。外部キーにしない（アルバムを消した後もタイルを消す行が残る）。
        // 人の一覧・公開には出さない。migration: 2026-12-13-00-00-04-add-social-ai-dzi-jobs-album-id.js
        album_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // claim の応答だけで渡す鍵（推測できない）。アルバムの DZI の progress・complete・fail・DELETE に要る。read・一覧には出さない
        claim_token: {type: 'string', maxlength: 36, nullable: true},
        '@@INDEXES@@': [
            ['status'],
            ['user_id', 'status'],
            ['status', 'claim_expires_at']
        ]
    },

    social_ai_dzi_job_projects: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        dzi_job_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        project_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        created_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['dzi_job_id', 'project_id']
        ]
    },

    social_ai_chart_jobs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        // Leading step type (image-fetch / csv-create / …), for display & filtering.
        type: {type: 'string', maxlength: 100, nullable: false, defaultTo: 'image-fetch'},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'queued'},
        // Ordered step array: [{id, type, status, payload, result, artifacts, error, history, progress}].
        // Job-level status is DERIVED from steps in the endpoint.
        steps: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        payload: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        result: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        progress: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        source_path: {type: 'string', maxlength: 2000, nullable: true},
        preview_url: {type: 'string', maxlength: 2000, nullable: true},
        error: {type: 'string', maxlength: 2000, nullable: true},
        claim_worker_id: {type: 'string', maxlength: 191, nullable: true},
        claim_expires_at: {type: 'dateTime', nullable: true},
        user_id: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true, index: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, references: 'social_groups.id', setNullDelete: true},
        // Generic project container (P1 — plan §0-1/§2-2). Plain indexed, NOT
        // a FK: project deletion cascades explicitly in the endpoint (M7).
        // Null = legacy MVP job (kept compatible, plan §9-3).
        project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        started_at: {type: 'dateTime', nullable: true},
        completed_at: {type: 'dateTime', nullable: true},
        '@@INDEXES@@': [
            ['status'],
            ['type', 'status'],
            ['user_id', 'status'],
            ['status', 'claim_expires_at']
        ]
    },

    social_ai_projects: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 191, nullable: false},
        description: {type: 'text', maxlength: 2000, nullable: true},
        // tags: JSON array (series: "01-China" etc. as tags — keeps the table
        // generic, plan §3-1). LIKE-scan searchable; normalized table only if a
        // tag-search requirement appears (review L3).
        tags: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        // User-controlled PUBLICATION state — enum: draft | published, set on
        // the project detail page. NOT derived from the jobs (review M2: the
        // old derived draft/active/completed scheme was removed).
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'draft', index: true},
        // 通常の一覧・選択肢に出すかどうかの内部区分（standard / family_workspace /
        // legacy_destination / system）。既存 DB は migration で backfill する。
        kind: {type: 'string', maxlength: 32, nullable: false, defaultTo: 'standard', index: true},
        user_id: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true, index: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, references: 'social_groups.id', setNullDelete: true},
        // 家族の「既定 project」。既定の project だけ group_id と同じ値を持ち、
        // それ以外は NULL（MySQL の UNIQUE は NULL を複数許すので、1家族に1つだけ既定を持てる）。
        // 値の設定は bootstrap endpoint だけ（docs/planning/simple-family-page-bootstrap-design.md）。
        default_group_id: {type: 'string', maxlength: 24, nullable: true, references: 'social_groups.id', setNullDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['default_group_id']
        ],
        '@@INDEXES@@': [
            ['user_id', 'status']
        ]
    },

    social_ai_project_members: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        project_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_ai_projects.id', cascadeDelete: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'users.id', cascadeDelete: true},
        role: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'viewer', validations: {isIn: [['viewer', 'editor']]}},
        created_by: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['project_id', 'user_id']
        ],
        '@@INDEXES@@': [
            ['project_id', 'role'],
            ['user_id', 'role']
        ]
    },

    // News avatar identity/profile. The image itself stays in
    // social_media_assets so the shared Gallery/Project search remains the
    // source of truth. This table only maps a stable presenter persona to a
    // voice tune and provider.
    social_ai_avatar_profiles: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        slug: {type: 'string', maxlength: 191, nullable: false, unique: true},
        display_name: {type: 'string', maxlength: 191, nullable: false},
        description: {type: 'string', maxlength: 2000, nullable: true},
        voice_provider: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'qwen'},
        voice_name: {type: 'string', maxlength: 191, nullable: false},
        locale: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'ja-JP'},
        persona: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'neutral'},
        gender_presentation: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'neutral'},
        provider: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'self-hosted'},
        default_for_news: {type: 'boolean', nullable: false, defaultTo: false, index: true},
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'draft', index: true, validations: {isIn: [['draft', 'active', 'retired']]}},
        rights_status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'pending', validations: {isIn: [['pending', 'approved', 'restricted']]}},
        disclosure_label: {type: 'string', maxlength: 191, nullable: true},
        created_by: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['status', 'default_for_news'],
            ['voice_provider', 'voice_name', 'locale']
        ]
    },

    // Immutable avatar image versions. A profile can be retired or pointed at
    // a newer version without changing old News job output reproducibility.
    social_ai_avatar_profile_versions: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        profile_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_ai_avatar_profiles.id', cascadeDelete: true},
        version: {type: 'integer', nullable: false, unsigned: true},
        image_asset_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_media_assets.id', setNullDelete: true},
        project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        source_kind: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'uploaded', validations: {isIn: [['uploaded', 'generated']]}},
        generation_model: {type: 'string', maxlength: 191, nullable: true},
        prompt_hash: {type: 'string', maxlength: 64, nullable: true},
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'draft', index: true, validations: {isIn: [['draft', 'active', 'retired']]}},
        approved_by: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['profile_id', 'status'],
            ['project_id', 'status']
        ],
        '@@UNIQUE_CONSTRAINTS@@': [
            ['profile_id', 'version']
        ]
    },

    // News Agent — pipeline job table. A SEPARATE FAMILY from chart: chart draws
    // relationship diagrams, news makes news jobs (user decision 2026-09-29). Job
    // ids are never shared across families; every `news-*` type shares this table.
    // `steps` is the pipeline; `items` is the WORK LIST (one entry per selected
    // article) so the desk UI can show "article 3 of 8 finished" rather than only a
    // percentage. The endpoint derives `progress` from `items` when present.
    social_ai_news_jobs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        type: {type: 'string', maxlength: 100, nullable: false, defaultTo: 'news-read'},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'queued'},
        progress: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        current_step_id: {type: 'string', maxlength: 191, nullable: true},
        status_message: {type: 'string', maxlength: 500, nullable: true},
        steps: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        items: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        payload: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        result: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        artifacts: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        error_code: {type: 'string', maxlength: 100, nullable: true},
        error_message: {type: 'text', nullable: true},
        project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        user_id: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true, index: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, references: 'social_groups.id', setNullDelete: true},
        scope_type: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'user'},
        claim_worker_id: {type: 'string', maxlength: 191, nullable: true},
        claim_expires_at: {type: 'dateTime', nullable: true},
        claim_generation: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        claim_token: {type: 'string', maxlength: 36, nullable: true},
        retry_count: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        started_at: {type: 'dateTime', nullable: true},
        completed_at: {type: 'dateTime', nullable: true},
        '@@INDEXES@@': [
            ['status'],
            ['type', 'status'],
            ['project_id', 'status'],
            ['user_id', 'status'],
            ['status', 'claim_expires_at']
        ]
    },

    social_ai_chart_job_media: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        chart_job_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_ai_chart_jobs.id', cascadeDelete: true},
        media_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_media_assets.id', cascadeDelete: true},
        role: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'output', index: true},
        source_kind: {type: 'string', maxlength: 20, nullable: true},
        step_id: {type: 'string', maxlength: 64, nullable: true},
        person_name: {type: 'string', maxlength: 191, nullable: true, index: true},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        caption: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['chart_job_id', 'role', 'sort_order'],
            ['chart_job_id', 'person_name']
        ]
    },

    // News-job ↔ media junction. Unlike chart (one job = one article's picture), a
    // news job carries MANY articles, so the junction records WHICH article each
    // artifact belongs to: `item_key` is the job's items[].key (slug) and `post_id`
    // is the Ghost post id when the item came from one.
    social_ai_news_job_media: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        news_job_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_ai_news_jobs.id', cascadeDelete: true},
        media_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_media_assets.id', cascadeDelete: true},
        role: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'output', index: true},
        source_kind: {type: 'string', maxlength: 20, nullable: true},
        step_id: {type: 'string', maxlength: 64, nullable: true},
        item_key: {type: 'string', maxlength: 191, nullable: true, index: true},
        post_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        person_name: {type: 'string', maxlength: 191, nullable: true, index: true},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        caption: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['news_job_id', 'role', 'sort_order'],
            ['news_job_id', 'item_key'],
            ['item_key', 'source_kind']
        ]
    },

    // Video family (2026-11-25, docs/planning/video-job-runner-plan.md in the front
    // repo). Images + script → voice → (optional) talking face → Remotion render.
    // A SEPARATE FAMILY from news/media/chart: own table, own asset link column
    // (social_media_assets.video_job_id), own junction, own owner_scope
    // ('video_jobs') and own S3 prefix. `payload` holds the template input (scenes,
    // lines, voice, avatar); `items` is the per-line work list the worker reports.
    // `avatar_consent_id` is lifted out of the payload so revoking a consent can
    // find (and cancel) the open jobs that use it.
    social_ai_video_jobs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        type: {type: 'string', maxlength: 100, nullable: false, defaultTo: 'video-render'},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'queued'},
        progress: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        current_step_id: {type: 'string', maxlength: 191, nullable: true},
        status_message: {type: 'string', maxlength: 500, nullable: true},
        steps: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        items: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        payload: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        result: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        artifacts: {type: 'text', maxlength: 1000000, fieldtype: 'long', nullable: true},
        error_code: {type: 'string', maxlength: 100, nullable: true},
        error_message: {type: 'text', nullable: true},
        project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        base_job_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        avatar_consent_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // Monthly budget (api/endpoints/utils/video-job-budget.js): micro-USD,
        // the month in the site timezone. Added by migration
        // 2026-11-25-00-00-06-add-video-job-cost-columns.
        cost_month: {type: 'string', maxlength: 7, nullable: true, index: true},
        cost_estimate_micros: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        cost_reserved_micros: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        cost_actual_micros: {type: 'integer', nullable: true, unsigned: true},
        user_id: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true, index: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, references: 'social_groups.id', setNullDelete: true},
        scope_type: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'user'},
        claim_worker_id: {type: 'string', maxlength: 191, nullable: true},
        claim_expires_at: {type: 'dateTime', nullable: true},
        claim_generation: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        claim_token: {type: 'string', maxlength: 36, nullable: true},
        retry_count: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        started_at: {type: 'dateTime', nullable: true},
        completed_at: {type: 'dateTime', nullable: true},
        '@@INDEXES@@': [
            ['status'],
            ['type', 'status'],
            ['project_id', 'status'],
            ['user_id', 'status'],
            ['status', 'claim_expires_at']
        ]
    },

    // One row per month of the video budget, locked (SELECT … FOR UPDATE) by every
    // budget check of that month so two checks cannot both pass
    // (api/endpoints/utils/video-job-budget.js). The month's use is the jobs'
    // rows plus what deleted jobs left here.
    social_ai_video_cost_months: {
        month: {type: 'string', maxlength: 7, nullable: false, primary: true},
        // What deleted jobs of the month cost and how many of them were videos:
        // deleting a job (or its project) never gives the budget back.
        removed_cost_micros: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        removed_jobs: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        created_at: {type: 'dateTime', nullable: false}
    },

    // Video-job ↔ media junction. `item_key` is the line / scene key the artifact
    // belongs to (one voice and one face clip per line).
    social_ai_video_job_media: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        video_job_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_ai_video_jobs.id', cascadeDelete: true},
        media_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_media_assets.id', cascadeDelete: true},
        role: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'output', index: true},
        source_kind: {type: 'string', maxlength: 20, nullable: true},
        step_id: {type: 'string', maxlength: 64, nullable: true},
        item_key: {type: 'string', maxlength: 191, nullable: true, index: true},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        caption: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['video_job_id', 'role', 'sort_order'],
            ['video_job_id', 'item_key']
        ]
    },

    // Consent to use a person's face photo as a video avatar (plan §7.2). A record,
    // never deleted: revoking sets revoked_at, blocks new jobs and cancels open
    // jobs that use it. `uses` is a JSON array: 'video_avatar' (show the photo in a
    // video) and 'lipsync' (send the photo and the script's voice to the external
    // lip-sync AI). `photo_asset_id` is a plain link to social_media_assets (NOT a
    // FK): the consent record must outlive the photo. `user_id` is a plain column
    // for the same reason (deleting the staff user must not delete the record).
    social_ai_avatar_consents: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        photo_asset_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        subject_name: {type: 'string', maxlength: 191, nullable: false},
        consented_by_name: {type: 'string', maxlength: 191, nullable: true},
        consented_at: {type: 'dateTime', nullable: false},
        uses: {type: 'text', maxlength: 65535, nullable: true},
        note: {type: 'text', maxlength: 65535, nullable: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        revoked_at: {type: 'dateTime', nullable: true},
        revoked_by: {type: 'string', maxlength: 24, nullable: true},
        revoke_reason: {type: 'string', maxlength: 500, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        updated_by: {type: 'string', maxlength: 24, nullable: false},
        '@@INDEXES@@': [
            ['user_id', 'revoked_at']
        ]
    },

    // 会員が Post を読んだ記録（会員ごとに 1 行。どの機能の記事でも使える共通の仕組み）
    // 一意は (post_id, member_id) を DB の一意制約で守る。API は重複したときに何もしない（既存行を返す）。
    // 記事・会員を消したら行も消える（cascadeDelete。個人情報を残さない）。
    members_post_reads: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'posts.id', cascadeDelete: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'members.id', cascadeDelete: true},
        read_at: {type: 'dateTime', nullable: false},
        created_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['post_id', 'member_id']
        ]
    },

    // 自治会の役員の名簿（表示のためだけ。権限の判定には使わない）
    // 電話は tel_consent（本人の同意）がある行だけを、会員・役員のセッションで返す。
    jichitai_officers: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        role: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
        name: {type: 'string', maxlength: 191, nullable: false},
        tel: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
        tel_consent: {type: 'bool', nullable: false, defaultTo: false},
        note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
        term: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
        sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },

    // 自治会の世帯（識別だけ。住所・連絡先は持たない）
    jichitai_households: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        name: {type: 'string', maxlength: 191, nullable: false},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['name']
        ]
    },

    // 会員と世帯の結び（1 世帯に複数の会員。1 人は 1 世帯）
    jichitai_member_households: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'members.id', cascadeDelete: true},
        household_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'jichitai_households.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['member_id']
        ]
    },

    // 会費の回（年 3 回の集金）
    jichitai_fee_rounds: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        year: {type: 'integer', nullable: false, unsigned: true},
        round: {type: 'integer', nullable: false, unsigned: true},
        name: {type: 'string', maxlength: 191, nullable: false},
        amount: {type: 'integer', nullable: true, unsigned: true},
        due_on: {type: 'dateTime', nullable: true},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['year', 'round']
        ]
    },

    // 会費の支払い（世帯 × 回。下書き → 提出 → 確定。訂正は金額が負の取り消しの行）
    jichitai_fee_payments: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        round_id: {type: 'string', maxlength: 24, nullable: false, references: 'jichitai_fee_rounds.id'},
        household_id: {type: 'string', maxlength: 24, nullable: false, references: 'jichitai_households.id'},
        amount: {type: 'integer', nullable: true},
        method: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'cash'},
        paid_on: {type: 'dateTime', nullable: true},
        band_name: {type: 'string', maxlength: 191, nullable: true},
        memo: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'draft'},
        reversal_of: {type: 'string', maxlength: 24, nullable: true},
        reversed_at: {type: 'dateTime', nullable: true},
        created_by_kind: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'staff'},
        created_by_id: {type: 'string', maxlength: 24, nullable: true},
        confirmed_by_kind: {type: 'string', maxlength: 20, nullable: true},
        confirmed_by_id: {type: 'string', maxlength: 24, nullable: true},
        confirmed_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            [['round_id', 'status'], 'jichitai_fee_payments_round_status_idx'],
            ['household_id']
        ]
    },

    // 会費の入金（銀行への入金。計画 5.3）。回ごとに複数行。手数料は引いて突き合わせる
    jichitai_deposits: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        round_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'jichitai_fee_rounds.id', cascadeDelete: true},
        received_on: {type: 'dateTime', nullable: false},
        amount: {type: 'integer', nullable: false, unsigned: true},
        fee: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        memo: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            [['round_id', 'received_on'], 'jichitai_deposits_round_received_idx']
        ]
    },

    // AI で読んだ写真の枚数（月ごとの合計。領収書・花代で同じ数。
    // 1 か月の上限は Host が環境変数 AI_PHOTO_MONTHLY_LIMIT で見る。0 は無制限）
    jichitai_ai_photo_months: {
        month: {type: 'string', maxlength: 7, nullable: false, primary: true},
        used: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        updated_at: {type: 'dateTime', nullable: false}
    },

    // 自治会の年間予定（役員向け。is_public の行だけ公開の口が返す）
    jichitai_schedule_entries: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        fiscal_year: {type: 'integer', nullable: false, unsigned: true},
        date: {type: 'dateTime', nullable: false},
        start_time: {type: 'string', maxlength: 5, nullable: true},
        end_time: {type: 'string', maxlength: 5, nullable: true},
        title: {type: 'string', maxlength: 191, nullable: false},
        kind: {type: 'string', maxlength: 40, nullable: false, defaultTo: ''},
        place: {type: 'string', maxlength: 191, nullable: true},
        note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
        is_public: {type: 'bool', nullable: false, defaultTo: false},
        post_id: {type: 'string', maxlength: 24, nullable: true},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            [['fiscal_year', 'date'], 'jichitai_schedule_entries_year_date_idx'],
            ['is_public']
        ]
    },

    // 自治会の予算（行事別）。科目 × 行事の予算を年度ごとに持つ（docs/planning/jichitai-budget-cleaning-plan.md）。
    // 実績は持たない（social_ledger_entries から数える）。event の '' は通年
    // （NULL にしない: 一意（年度・科目・行事）を DB で守るため）
    jichitai_budgets: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        fiscal_year: {type: 'integer', nullable: false, index: true},
        // 支出（expense・既定）か収入（income: 自治会費・助成金など）か。決算報告の収入の部・支出の部に分ける。
        // migration: 2026-12-26-00-00-00-add-jichitai-budgets-kind.js
        kind: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'expense', validations: {isIn: [['expense', 'income']]}},
        category: {type: 'string', maxlength: 191, nullable: false},
        event: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
        amount: {type: 'integer', unsigned: true, nullable: false, defaultTo: 0},
        note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['fiscal_year', 'category'],
            ['fiscal_year', 'event']
        ],
        '@@UNIQUE_CONSTRAINTS@@': [
            ['fiscal_year', 'category', 'event']
        ]
    },

    // 自治会の主要財産・主要備品（監査資料・総会資料の「財産報告」）。年度をまたいで持つ一覧。
    // kind: property（主要財産: 神輿・建物・土地など）／ equipment（主要備品: 発電機・机・椅子など）。
    // 取得年月・数量は原本どおり文字で持つ（「S22年 7月」「不明」「大胴 1台」など）。
    // 処分したら disposed_on（'YYYY-MM-DD'）を入れる（行は消さない。その日より後の年度末の一覧に出さない）。
    // migration: 2026-12-26-00-00-01-add-jichitai-assets-table.js
    jichitai_assets: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        kind: {type: 'string', maxlength: 16, nullable: false, validations: {isIn: [['property', 'equipment']]}},
        sort_order: {type: 'integer', nullable: false, defaultTo: 0},
        acquired: {type: 'string', maxlength: 64, nullable: false, defaultTo: ''},
        name: {type: 'string', maxlength: 191, nullable: false},
        quantity: {type: 'string', maxlength: 64, nullable: false, defaultTo: ''},
        note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
        disposed_on: {type: 'string', maxlength: 10, nullable: true},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['kind', 'sort_order']
        ]
    },

    // 自治会の総会資料（年度ごとの総会 1 件と、その章立て）。役員だけ。公開しない。
    // 1 年度に 1 件（臨時総会は同じ年度の資料を直して出す。2026-12-27 の決定）。
    // held_on は 'YYYY-MM-DD'（jichitai_assets の disposed_on と同じく文字）。
    // migration: 2026-12-26-03-00-00-add-jichitai-general-meetings-tables.js
    jichitai_general_meetings: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        fiscal_year: {type: 'integer', nullable: false},
        number: {type: 'integer', nullable: true},
        title: {type: 'string', maxlength: 191, nullable: false},
        held_on: {type: 'string', maxlength: 10, nullable: true},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['fiscal_year']
        ]
    },

    // 総会資料の章（1 行 = 1 章）。kind: text（文を書く）／ source（監査資料などから取り込む）／ draft（下書き）。
    // 本文は Ghost の Post（下書き・タグ #総会資料）に持ち、post_id で指す（post_revisions で前の版が残る）。
    // Post を作る・直す・消すのは front。source_key は 'audit:2025' など取り込み元の印。
    jichitai_meeting_sections: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        meeting_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'jichitai_general_meetings.id', cascadeDelete: true},
        sort_order: {type: 'integer', nullable: false, defaultTo: 0},
        title: {type: 'string', maxlength: 191, nullable: false},
        kind: {type: 'string', maxlength: 20, nullable: false, validations: {isIn: [['text', 'source', 'draft']]}},
        department: {type: 'string', maxlength: 40, nullable: true},
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'draft', validations: {isIn: [['draft', 'ready']]}},
        post_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        source_key: {type: 'string', maxlength: 191, nullable: true},
        source_file: {type: 'string', maxlength: 191, nullable: true},
        imported_at: {type: 'dateTime', nullable: true},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },

    // 自治会の清掃の当番（docs/planning/jichitai-budget-cleaning-plan.md）。
    // 日付 × 班 で 1 行。年間予定（jichitai_schedule_entries）の「自治会館清掃」とは別に持つ
    // （予定は住民向けの日付、当番は役員の割り当て）。氏名・連絡先は持たない（班の名前だけ）。公開しない。
    jichitai_cleaning_duties: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        fiscal_year: {type: 'integer', nullable: false, index: true},
        // 清掃の日（'YYYY-MM-DD'。出納帳の entry_date と同じく文字で持つ）。
        date: {type: 'string', maxlength: 10, nullable: false, index: true},
        band_name: {type: 'string', maxlength: 191, nullable: false},
        note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['fiscal_year', 'date']
        ],
        '@@UNIQUE_CONSTRAINTS@@': [
            ['date', 'band_name']
        ]
    },

    // 自治会の ToDo
    jichitai_todos: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        title: {type: 'string', maxlength: 191, nullable: false},
        assignee: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
        due_on: {type: 'dateTime', nullable: true},
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'open'},
        done_at: {type: 'dateTime', nullable: true},
        meeting_post_id: {type: 'string', maxlength: 24, nullable: true},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['status'],
            ['due_on']
        ]
    },

    // 理事会の出欠（レジュメの本文は Post）
    jichitai_meeting_attendance: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        meeting_post_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'posts.id', cascadeDelete: true},
        officer_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'jichitai_officers.id', cascadeDelete: true},
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'absent'},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['meeting_post_id', 'officer_id']
        ]
    },

    // 自治会の花代（寄付）。公開の口は is_public の行だけ。名前は publish_donor_name の行だけ
    jichitai_donations: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        event: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
        donor_name: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
        amount: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        kind: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'cash'},
        item: {type: 'string', maxlength: 191, nullable: true},
        note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
        is_public: {type: 'bool', nullable: false, defaultTo: false},
        received_on: {type: 'dateTime', nullable: true},
        // 班（「1班」など。自由入力。NULL は班なし）。写真を撮ったときに選ぶ
        band_name: {type: 'string', maxlength: 191, nullable: true},
        // 読んだ封筒の写真（gallery の asset。外部キーではない）。自分の画像なら project は問わない
        photo_asset_id: {type: 'string', maxlength: 24, nullable: true},
        // 写真の中身の SHA-256（同じ写真を二重に登録しないための照合。asset の id は上げるたびに変わる）
        photo_sha256: {type: 'string', maxlength: 64, nullable: true},
        // 名前も公開するか（2026-12-06 の決定）。is_public とは別の印で、既定は出さない。
        // 既存の is_public の行が遡って名前を出さないように、専用の列にする
        publish_donor_name: {type: 'bool', nullable: false, defaultTo: false},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['event'],
            ['is_public'],
            ['band_name']
        ]
    },

    // 行事の当日表（時刻 × 何を × 役割。is_public の行だけ公開の口が返す）
    jichitai_event_shifts: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        event_post_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'posts.id', cascadeDelete: true},
        date: {type: 'dateTime', nullable: true},
        start_time: {type: 'string', maxlength: 5, nullable: false},
        end_time: {type: 'string', maxlength: 5, nullable: true},
        title: {type: 'string', maxlength: 191, nullable: false},
        note: {type: 'string', maxlength: 500, nullable: false, defaultTo: ''},
        roles: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
        // 担当者の名前（JSON 配列の文字列。読めなければカンマ・読点でも読む。
        // 公開の印の行だけ公開の口が返す。2026-12-06 の決定）
        assignees: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
        is_public: {type: 'bool', nullable: false, defaultTo: false},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            ['event_post_id', 'is_public']
        ]
    },

    social_ai_avatar_broadcast_selections: {
        post_id: {type: 'string', maxlength: 24, nullable: false, primary: true, references: 'posts.id', cascadeDelete: true},
        project_id: {type: 'string', maxlength: 24, nullable: true, references: 'social_ai_projects.id', setNullDelete: true},
        media_id: {type: 'string', maxlength: 24, nullable: true, unique: true, references: 'social_media_assets.id', cascadeDelete: true},
        rendition: {type: 'string', maxlength: 40, nullable: false},
        revision: {type: 'integer', nullable: false, unsigned: true, defaultTo: 1},
        created_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        updated_by: {type: 'string', maxlength: 24, nullable: false, references: 'users.id', cascadeDelete: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@INDEXES@@': [
            [['project_id', 'updated_at'], 'avatar_broadcast_sel_project_updated_idx'],
            ['media_id']
        ]
    },

    // Denormalized keyword-search index for core posts (mirrors the estate search
    // index pattern). One row per post.
    // - `search_text` = title + excerpt + tags + author + body (the combined blob;
    //   FULLTEXT-searched as "search everything", body included for now — monitor
    //   size in production and cap the body portion later if needed).
    // - per-field columns (title/excerpt/tag/author) support field-restricted search.
    // FULLTEXT(ngram) indexes (combined on `search_text` + one per field) are added
    // by a raw migration (schema.js @@INDEXES@@ cannot express WITH PARSER ngram).
    // Regular index on (status, published_at) for facet/sort. Source of truth is
    // `posts`; rows are upserted on post save.
    post_search_index: {
        post_id: {type: 'string', maxlength: 24, nullable: false, primary: true, references: 'posts.id', cascadeDelete: true},
        search_text: {type: 'text', maxlength: 1000000000, fieldtype: 'long', nullable: true},
        title_text: {type: 'string', maxlength: 2000, nullable: true},
        excerpt_text: {type: 'text', maxlength: 65535, nullable: true},
        tag_text: {type: 'text', maxlength: 65535, nullable: true},
        author_text: {type: 'string', maxlength: 1000, nullable: true},
        status: {type: 'string', maxlength: 50, nullable: false, defaultTo: 'draft'},
        visibility: {type: 'string', maxlength: 50, nullable: true},
        featured: {type: 'bool', nullable: false, defaultTo: false},
        published_at: {type: 'dateTime', nullable: true},
        updated_at: {type: 'dateTime', nullable: true},
        group_id: {type: 'string', maxlength: 24, nullable: true},
        author_ids: {type: 'text', maxlength: 65535, nullable: true},
        '@@INDEXES@@': [
            ['status', 'published_at']
        ]
    },

    content_products: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        slug: {type: 'string', maxlength: 191, nullable: false, unique: true},
        name: {type: 'string', maxlength: 191, nullable: false},
        description: {type: 'text', nullable: true},
        product_type: {type: 'string', maxlength: 50, nullable: false, index: true},
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'draft', index: true},
        created_by: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'users.id'},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },
    content_product_prices: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        content_product_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'content_products.id', cascadeDelete: true},
        stripe_product_id: {type: 'string', maxlength: 191, nullable: true, index: true},
        stripe_price_id: {type: 'string', maxlength: 191, nullable: true, unique: true},
        amount: {type: 'integer', nullable: false, unsigned: true},
        currency: {type: 'string', maxlength: 10, nullable: false},
        active: {type: 'boolean', nullable: false, defaultTo: true, index: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },
    content_product_items: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        content_product_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'content_products.id', cascadeDelete: true},
        content_type: {type: 'string', maxlength: 50, nullable: false},
        content_id: {type: 'string', maxlength: 191, nullable: false},
        sort_order: {type: 'integer', nullable: false, defaultTo: 0},
        required: {type: 'boolean', nullable: false, defaultTo: true},
        access_mode: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'preview', index: true},
        source_status: {type: 'string', maxlength: 30, nullable: true},
        source_visibility: {type: 'string', maxlength: 30, nullable: true},
        source_title: {type: 'string', maxlength: 500, nullable: true},
        source_slug: {type: 'string', maxlength: 191, nullable: true},
        source_url: {type: 'string', maxlength: 2000, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },
    content_product_orders: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'members.id', cascadeDelete: true},
        content_product_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'content_products.id', cascadeDelete: true},
        content_product_price_id: {type: 'string', maxlength: 24, nullable: false, references: 'content_product_prices.id'},
        stripe_customer_id: {type: 'string', maxlength: 191, nullable: true, index: true},
        stripe_checkout_session_id: {type: 'string', maxlength: 191, nullable: false, unique: true},
        stripe_payment_intent_id: {type: 'string', maxlength: 191, nullable: true, index: true},
        status: {type: 'string', maxlength: 30, nullable: false, defaultTo: 'pending', index: true},
        amount: {type: 'integer', nullable: false, unsigned: true},
        currency: {type: 'string', maxlength: 10, nullable: false},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },
    member_entitlements: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        member_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'members.id', cascadeDelete: true},
        content_product_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'content_products.id', cascadeDelete: true},
        order_id: {type: 'string', maxlength: 24, nullable: false, unique: true, references: 'content_product_orders.id', cascadeDelete: true},
        status: {type: 'string', maxlength: 30, nullable: false, defaultTo: 'active', index: true},
        granted_at: {type: 'dateTime', nullable: false},
        expires_at: {type: 'dateTime', nullable: true},
        refunded_at: {type: 'dateTime', nullable: true},
        revoked_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        // "Does this member already own this product?" lookup. Declared in
        // 2026-09-07-00-00-04-add-member-entitlements-table.js but missing from
        // this file, so a fresh DB had no such index.
        '@@INDEXES@@': [
            ['member_id', 'content_product_id', 'status']
        ]
    },

    post_media: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        post_id: {type: 'string', maxlength: 24, nullable: false, references: 'posts.id', cascadeDelete: true},
        media_id: {type: 'string', maxlength: 24, nullable: true, references: 'social_media_assets.id', setNullDelete: true},
        media_type: {type: 'string', maxlength: 20, nullable: false, validations: {isIn: [['image', 'video', 'audio']]}},
        source_url: {type: 'string', maxlength: 2000, nullable: false},
        source_url_hash: {type: 'string', maxlength: 64, nullable: false, index: true},
        thumbnail_url: {type: 'string', maxlength: 2000, nullable: true},
        caption: {type: 'string', maxlength: 1000, nullable: true},
        alt: {type: 'string', maxlength: 1000, nullable: true},
        role: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'content', validations: {isIn: [['feature', 'content']]}},
        sort_order: {type: 'integer', nullable: false, defaultTo: 0},
        lexical_node_key: {type: 'string', maxlength: 191, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: true},
        '@@INDEXES@@': [
            ['post_id', 'sort_order']
        ],
        '@@UNIQUE_CONSTRAINTS@@': [
            ['post_id', 'source_url_hash', 'role']
        ]
    },

    social_ai_project_links: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        // Plain indexed, NOT a FK — project deletion cascades explicitly in the
        // project destroy endpoint.
        project_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        link_type: {type: 'string', maxlength: 50, nullable: false},
        link_id: {type: 'string', maxlength: 24, nullable: false},
        link_title: {type: 'string', maxlength: 191, nullable: true},
        link_url: {type: 'string', maxlength: 2000, nullable: true},
        sort_order: {type: 'integer', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        created_by: {type: 'string', maxlength: 24, nullable: true}
    },

    // 2026-09-12: these two tables existed only in 5.116 migrations.
    // knex-migrator's init() builds tables from schema.js and bulk-INSERTs the
    // versions/** filenames into the migrations table WITHOUT running them, so a
    // table that lives only in a migration is never created on a fresh database.
    // Production was built up by applying migrations in order and never noticed;
    // only tenant automation, which creates a fresh DB every time, broke.
    // Definitions match the final state of 2026-03-08-00-00-04 / -05 / -06 / -07 / -08.
    social_ai_reminders: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'users.id', cascadeDelete: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_groups.id', cascadeDelete: true},
        title: {type: 'string', maxlength: 500, nullable: false},
        note: {type: 'text', maxlength: 1000000, nullable: true},
        remind_at: {type: 'dateTime', nullable: false, index: true},
        timezone: {type: 'string', maxlength: 64, nullable: true},
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'active', index: true},
        cancelled_at: {type: 'dateTime', nullable: true, index: true},
        created_at: {type: 'dateTime', nullable: false, index: true},
        updated_at: {type: 'dateTime', nullable: false, index: true},
        recurrence_type: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'none'},
        recurrence_interval: {type: 'integer', nullable: false, unsigned: true, defaultTo: 1},
        reminder_message_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        reminder_batch_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        source_message_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        created_by_user_message_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        source_type: {type: 'string', maxlength: 32, nullable: true, index: true},
        source_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        '@@INDEXES@@': [
            ['user_id', 'group_id', 'status', 'remind_at'],
            ['group_id', 'status', 'remind_at']
        ]
    },

    social_ai_reminder_events: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        reminder_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'social_ai_reminders.id', cascadeDelete: true},
        user_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'users.id', cascadeDelete: true},
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_groups.id', cascadeDelete: true},
        scheduled_at: {type: 'dateTime', nullable: true, index: true},
        prompted_at: {type: 'dateTime', nullable: true, index: true},
        answered_at: {type: 'dateTime', nullable: true, index: true},
        answer_type: {type: 'string', maxlength: 32, nullable: false, defaultTo: 'acknowledged', index: true},
        answer_text: {type: 'text', maxlength: 1000000, nullable: true},
        channel: {type: 'string', maxlength: 32, nullable: true, index: true},
        created_at: {type: 'dateTime', nullable: false, index: true},
        updated_at: {type: 'dateTime', nullable: false, index: true},
        '@@INDEXES@@': [
            ['user_id', 'group_id', 'created_at'],
            ['reminder_id', 'answered_at']
        ]
    },

    // 思い出のアルバム（冊子・1 枚もの）。front docs/planning/memory-album-plan.md §8・§9。
    // 範囲は group_id（家族）・event_tag_id（イベントのタグ。slug は event-）・project_id のどれか 1 つ。
    // 写真は参照だけ（content の JSON に Post の id と画像の URL）。PDF・動画は S3 の公開しない key（ギャラリーの行にしない）。
    // migration: 2026-12-13-00-00-01-add-social-photo-albums-table.js
    social_photo_albums: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        // 作った人（記録。人を消してもイベントのアルバムは残すので外部キーにしない）
        owner_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        // 家族のグループを消したら、そのアルバムも消える
        group_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_groups.id', cascadeDelete: true},
        event_tag_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        title: {type: 'string', maxlength: 191, nullable: false},
        // book | poster
        kind: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'book'},
        template: {type: 'string', maxlength: 64, nullable: false},
        // a4-landscape など
        paper: {type: 'string', maxlength: 32, nullable: false},
        // ページ・写真の参照・文字・色・字体（JSON の文字列。API は 512 KB まで）
        content: {type: 'text', maxlength: 1000000, fieldtype: 'medium', nullable: false},
        pdf_key: {type: 'string', maxlength: 500, nullable: true},
        video_key: {type: 'string', maxlength: 500, nullable: true},
        // draft | rendering | ready | stale
        status: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'draft'},
        // イベントのページに載せるか（イベントのアルバムだけ）
        event_published: {type: 'boolean', nullable: false, defaultTo: false},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },

    // 思い出アルバムの PDF のジョブ（front docs/planning/memory-album-plan.md §7 のやり方 B・PR 4）。
    // PDF は S3 の公開しない albums/<album_id>/<job id>.pdf。アルバムの行の pdf_key が今の PDF（ジョブの行を消しても PDF は残る）。
    // migration: 2026-12-13-00-00-02-add-social-ai-album-jobs-table.js
    social_ai_album_jobs: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        // アルバム（外部キーにしない。アルバムを消した後も片付けのジョブが album_id を持つ）
        album_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        // 頼んだ人（片付けのジョブは null）
        user_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        // render（PDF を作る）| cleanup（アルバムを消した後に S3 の albums/<id>/ を消す）
        action: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'render'},
        // queued | running | completed | failed | cancelled
        status: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'queued', index: true},
        paper: {type: 'string', maxlength: 32, nullable: true},
        // 頼んだ人の画面の言葉（ja・en・zh）。印刷用のページを同じ言葉で開く（日付・「n ページ」など）
        locale: {type: 'string', maxlength: 8, nullable: true},
        // 作るときに固めた、写真の元（JSON の配列: Post の id と、プロジェクトのギャラリーの画像の `gallery:<asset id>`）。
        // 印刷用のページはこの中の、今も見られるものだけを読む
        post_ids: {type: 'text', maxlength: 65535, nullable: true},
        progress: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        pdf_key: {type: 'string', maxlength: 500, nullable: true},
        page_count: {type: 'integer', nullable: true, unsigned: true},
        error: {type: 'string', maxlength: 64, nullable: true},
        attempts: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
        // 印刷用のページを開く鍵（claim のときに作る。そのジョブだけ・読むだけ・15 分）。ハッシュ（sha256）だけを持つ
        access_key_hash: {type: 'string', maxlength: 64, nullable: true, index: true},
        access_key_expires_at: {type: 'dateTime', nullable: true},
        claim_worker_id: {type: 'string', maxlength: 100, nullable: true},
        claim_expires_at: {type: 'dateTime', nullable: true},
        started_at: {type: 'dateTime', nullable: true},
        finished_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    },

    // 思い出アルバムの印刷の依頼（郵送）。front docs/planning/memory-album-plan.md §8・§11 の 2・9（PR 5）。
    // 頼めるのはアルバムを作った人だけ。見る・状態を変えるのは管理者（頼んだ人は自分の依頼を読むだけ）。
    // migration: 2026-12-13-00-00-03-add-social-album-print-orders-table.js
    social_album_print_orders: {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        // アルバム（外部キーにしない。アルバムを消しても依頼は残す。題名は album_title に写す）
        album_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        album_title: {type: 'string', maxlength: 191, nullable: false},
        // 頼んだ人（アルバムを作った人）
        requester_id: {type: 'string', maxlength: 24, nullable: false, index: true},
        // 依頼のときの PDF（S3 の公開しない albums/<album_id>/<job id>.pdf）。依頼が終わるまで worker は消さない
        pdf_key: {type: 'string', maxlength: 500, nullable: true},
        // お届け先（個人の情報。依頼した人と管理者だけが見る。終わってから 90 日で消す）
        recipient_name: {type: 'string', maxlength: 191, nullable: true},
        postal_code: {type: 'string', maxlength: 16, nullable: true},
        address: {type: 'string', maxlength: 500, nullable: true},
        phone: {type: 'string', maxlength: 32, nullable: true},
        copies: {type: 'integer', nullable: false, unsigned: true, defaultTo: 1},
        // received | printing | sent | cancelled
        status: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'received', index: true},
        // 頼んだ人の画面の言葉（ja・en・zh。受け付けのメール）
        locale: {type: 'string', maxlength: 8, nullable: true},
        // sent / cancelled にした日（ここから 90 日でお届け先を消す）
        finished_at: {type: 'dateTime', nullable: true},
        address_deleted_at: {type: 'dateTime', nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    }

};
