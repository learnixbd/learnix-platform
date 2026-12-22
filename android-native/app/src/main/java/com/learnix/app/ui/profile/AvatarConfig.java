package com.learnix.app.ui.profile;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

public class AvatarConfig {
    public static final String PREFIX = "learnix-avatar:";

    public static final String[] HAIR_COLORS = {
            "#111827", "#452719", "#A85B0A", "#FFFFFF", "#9333EA"
    };
    public static final String[] GLASSES_COLORS = {
            "#0F172A", "#EF4444", "#38BDF8", "#16A34A", "#9333EA", "#F97316", "#F472B6"
    };
    public static final String[] SHIRT_COLORS = {
            "#0B7B9E", "#7E22CE", "#B91C1C", "#262626", "#00A651", "#FFFFFF"
    };
    public static final String[] BG_COLORS = {
            "#A5A6F6", "#BFDBFE", "#BBF7D0", "#FDE68A", "#FECDD3", "#E9D5FF", "#FED7AA", "#E2E8F0"
    };

    public int hair = 0;
    public String hairColor = "#111827";
    public int facialHair = 0;
    public String facialHairColor = "#111827";
    public int beard = 0;
    public String beardColor = "#111827";
    public int glasses = 0;
    public String glassesColor = "#0F172A";
    public String shirtColor = "#0B7B9E";
    public int pet = 0;
    public int accessory = 0;
    public int hat = 0;
    public String bgColor = "#A5A6F6";

    public static boolean isCustomAvatar(String avatarUrl) {
        return avatarUrl != null && avatarUrl.startsWith(PREFIX);
    }

    public static AvatarConfig parse(String avatarUrl) {
        AvatarConfig cfg = new AvatarConfig();
        if (!isCustomAvatar(avatarUrl)) return cfg;
        try {
            JsonObject obj = JsonParser.parseString(avatarUrl.substring(PREFIX.length())).getAsJsonObject();
            if (obj.has("hair")) cfg.hair = obj.get("hair").getAsInt();
            if (obj.has("hairColor")) cfg.hairColor = obj.get("hairColor").getAsString();
            if (obj.has("facialHair")) cfg.facialHair = obj.get("facialHair").getAsInt();
            if (obj.has("facialHairColor")) cfg.facialHairColor = obj.get("facialHairColor").getAsString();
            if (obj.has("beard")) cfg.beard = obj.get("beard").getAsInt();
            if (obj.has("beardColor")) cfg.beardColor = obj.get("beardColor").getAsString();
            if (obj.has("glasses")) cfg.glasses = obj.get("glasses").getAsInt();
            if (obj.has("glassesColor")) cfg.glassesColor = obj.get("glassesColor").getAsString();
            if (obj.has("shirtColor")) cfg.shirtColor = obj.get("shirtColor").getAsString();
            if (obj.has("pet")) cfg.pet = obj.get("pet").getAsInt();
            if (obj.has("accessory")) cfg.accessory = obj.get("accessory").getAsInt();
            if (obj.has("hat")) cfg.hat = obj.get("hat").getAsInt();
            if (obj.has("bgColor")) cfg.bgColor = obj.get("bgColor").getAsString();
        } catch (Exception ignored) {
        }
        return cfg;
    }

    public String serialize() {
        JsonObject obj = new JsonObject();
        obj.addProperty("hair", hair);
        obj.addProperty("hairColor", hairColor);
        obj.addProperty("facialHair", facialHair);
        obj.addProperty("facialHairColor", facialHairColor);
        obj.addProperty("beard", beard);
        obj.addProperty("beardColor", beardColor);
        obj.addProperty("glasses", glasses);
        obj.addProperty("glassesColor", glassesColor);
        obj.addProperty("shirtColor", shirtColor);
        obj.addProperty("pet", pet);
        obj.addProperty("accessory", accessory);
        obj.addProperty("hat", hat);
        obj.addProperty("bgColor", bgColor);
        return PREFIX + obj.toString();
    }
}
