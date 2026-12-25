package kz.s7robotics.tablet;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * The mentor's panel over the lesson: a PIN pad with big keys and a board of tiles. Built in code, without the system
 * keyboard and dialogs: they are cramped on a tablet and bring the system bars back.
 */
@SuppressLint("ViewConstructor")
final class Panel extends FrameLayout {
    static final int INK = 0xFF0E1E45, SOFT = 0xFF42557F, BLUE = 0xFF1277BA, SKY = 0xFFD9EEFB, YELLOW = 0xFFFFC83D, GREEN = 0xFF1F9D57, RED = 0xFFB3261E;

    interface Pin {
        /** null: accepted (the panel shows something else now), otherwise the reason. */
        String enter(String pin);
    }

    private final Runnable close;
    private final LinearLayout card;
    private LinearLayout row;

    Panel(Context c, Runnable close) {
        super(c);
        this.close = close;
        setBackgroundColor(0xB30E1E45);
        setClickable(true); // nothing reaches the lesson under the panel
        setOnClickListener(v -> close.run());
        card = new LinearLayout(c);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(round(Color.WHITE, 28));
        card.setClickable(true);
        addView(card, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER));
    }

    // ---------- PIN ----------

    void pin(String title, String hint, Pin check) {
        card.removeAllViews();
        size(LayoutParams.WRAP_CONTENT);
        card.setPadding(dp(32), dp(20), dp(32), dp(24));
        header(title, hint, 336);

        StringBuilder typed = new StringBuilder();
        TextView dots = text("", 34, INK, true);
        dots.setGravity(Gravity.CENTER);
        dots.setLetterSpacing(0.35f);
        card.addView(dots, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(46)));
        TextView error = text("", 16, RED, true);
        error.setGravity(Gravity.CENTER);
        card.addView(error, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(26)));
        Runnable draw = () -> {
            StringBuilder s = new StringBuilder();
            for (int i = 0; i < typed.length(); i++) s.append('●');
            dots.setText(s.length() == 0 ? "" : s);
            dots.setContentDescription("Введено цифр: " + typed.length());
        };
        String[] keys = {"1", "2", "3", "4", "5", "6", "7", "8", "9", "<", "0", "OK"};
        LinearLayout line = null;
        for (int i = 0; i < keys.length; i++) {
            if (i % 3 == 0) {
                line = new LinearLayout(getContext());
                line.setBaselineAligned(false);
                card.addView(line);
            }
            String k = keys[i];
            View key;
            if ("<".equals(k)) {
                ImageView v = new ImageView(getContext());
                v.setImageResource(R.drawable.ic_backspace);
                v.setImageTintList(ColorStateList.valueOf(INK));
                v.setScaleType(ImageView.ScaleType.CENTER);
                v.setContentDescription("Стереть");
                key = v;
            } else {
                TextView v = text(k, "OK".equals(k) ? 22 : 28, "OK".equals(k) ? Color.WHITE : INK, true);
                v.setGravity(Gravity.CENTER);
                key = v;
            }
            key.setBackground(press("OK".equals(k) ? BLUE : SKY, 18));
            key.setOnClickListener(v -> {
                error.setText("");
                if ("OK".equals(k)) {
                    String why = check.enter(typed.toString());
                    if (why == null) return;
                    typed.setLength(0);
                    error.setText(why);
                } else if ("<".equals(k)) {
                    if (typed.length() > 0) typed.setLength(typed.length() - 1);
                } else if (typed.length() < 8) {
                    typed.append(k);
                }
                draw.run();
            });
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(102), dp(68));
            p.setMargins(dp(5), dp(5), dp(5), dp(5));
            line.addView(key, p);
        }
        draw.run();
    }

    // ---------- the board of tiles ----------

    /** Starts the menu; then chips(), section() and tile() in the order they are shown. */
    void menu(String title) {
        card.removeAllViews();
        card.setPadding(dp(28), dp(18), dp(28), dp(14));
        header(title, null, 0);
        ScrollView scroll = new ScrollView(getContext());
        LinearLayout list = new LinearLayout(getContext());
        list.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(list);
        card.addView(scroll, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        card.setTag(list);
        row = null;
        LayoutParams p = (LayoutParams) card.getLayoutParams();
        p.width = LayoutParams.MATCH_PARENT;
        p.height = LayoutParams.MATCH_PARENT;
        p.setMargins(dp(28), dp(20), dp(28), dp(20));
        card.setLayoutParams(p);
    }

    /** State of the tablet: text and a colour. */
    void chips(Object... textAndColour) {
        LinearLayout line = new LinearLayout(getContext());
        for (int i = 0; i < textAndColour.length; i += 2) {
            TextView t = text((String) textAndColour[i], 15, Color.WHITE, true);
            int colour = (Integer) textAndColour[i + 1];
            if (colour == YELLOW || colour == SKY) t.setTextColor(INK);
            t.setBackground(round(colour, 16));
            t.setPadding(dp(12), dp(5), dp(12), dp(6));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
            p.setMargins(0, 0, dp(8), dp(4));
            line.addView(t, p);
        }
        list().addView(line);
    }

    void section(String title) {
        TextView t = text(title, 16, SOFT, true);
        t.setPadding(dp(4), dp(10), 0, dp(2));
        list().addView(t);
        row = null;
    }

    /** Four in a row. sub: the state or a short explanation, may be null. */
    void tile(int icon, String title, String sub, int colour, Runnable action) {
        if (row == null || row.getChildCount() == 4) {
            row = new LinearLayout(getContext());
            row.setWeightSum(4);
            list().addView(row);
        }
        boolean dark = colour != SKY && colour != YELLOW;
        LinearLayout t = new LinearLayout(getContext());
        t.setGravity(Gravity.CENTER_VERTICAL);
        t.setPadding(dp(14), dp(8), dp(10), dp(8));
        t.setBackground(press(colour, 18));
        t.setOnClickListener(v -> action.run());
        ImageView i = new ImageView(getContext());
        i.setImageResource(icon);
        i.setImageTintList(ColorStateList.valueOf(dark ? Color.WHITE : INK));
        LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(dp(28), dp(28));
        ip.setMarginEnd(dp(12));
        t.addView(i, ip);
        LinearLayout words = new LinearLayout(getContext());
        words.setOrientation(LinearLayout.VERTICAL);
        TextView a = text(title, 17, dark ? Color.WHITE : INK, true);
        a.setMaxLines(2);
        a.setEllipsize(TextUtils.TruncateAt.END);
        words.addView(a);
        if (sub != null) {
            TextView b = text(sub, 14, dark ? Color.WHITE : SOFT, false);
            b.setMaxLines(2);
            words.addView(b);
        }
        t.addView(words, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, dp(76), 1);
        p.setMargins(dp(4), dp(4), dp(4), dp(4));
        row.addView(t, p);
    }

    /** A question before something serious. */
    void ask(String title, String message, String yes, Runnable action, Runnable back) {
        card.removeAllViews();
        size(dp(560));
        card.setPadding(dp(32), dp(20), dp(32), dp(24));
        header(title, message, 0);
        LinearLayout line = new LinearLayout(getContext());
        line.setGravity(Gravity.END);
        line.setPadding(0, dp(18), 0, 0);
        button(line, "Отмена", SKY, back);
        button(line, yes, RED, action);
        card.addView(line);
    }

    private void button(LinearLayout to, String title, int colour, Runnable action) {
        TextView t = text(title, 18, colour == SKY ? INK : Color.WHITE, true);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(26), 0, dp(26), 0);
        t.setBackground(press(colour, 18));
        t.setOnClickListener(v -> action.run());
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, dp(56));
        p.setMarginStart(dp(12));
        to.addView(t, p);
    }

    // ---------- helpers ----------

    private LinearLayout list() {
        return (LinearLayout) card.getTag();
    }

    private void size(int width) {
        LayoutParams p = (LayoutParams) card.getLayoutParams();
        p.width = width;
        p.height = LayoutParams.WRAP_CONTENT;
        p.setMargins(0, 0, 0, 0);
        card.setLayoutParams(p);
    }

    private void header(String title, String hint, int widthDp) {
        LinearLayout line = new LinearLayout(getContext());
        line.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout words = new LinearLayout(getContext());
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(text(title, 24, INK, true));
        if (hint != null) words.addView(text(hint, 16, SOFT, false));
        line.addView(words, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
        ImageView x = new ImageView(getContext());
        x.setImageResource(R.drawable.ic_close);
        x.setImageTintList(ColorStateList.valueOf(INK));
        x.setScaleType(ImageView.ScaleType.CENTER);
        x.setBackground(press(SKY, 24));
        x.setContentDescription("Закрыть");
        x.setOnClickListener(v -> close.run());
        LinearLayout.LayoutParams xp = new LinearLayout.LayoutParams(dp(48), dp(48));
        xp.setMarginStart(dp(12));
        line.addView(x, xp);
        card.addView(line, new LinearLayout.LayoutParams(widthDp > 0 ? dp(widthDp) : LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
    }

    private TextView text(String s, int sp, int colour, boolean bold) {
        TextView t = new TextView(getContext());
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(colour);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private GradientDrawable round(int colour, int radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(colour);
        d.setCornerRadius(dp(radius));
        return d;
    }

    private Drawable press(int colour, int radius) {
        return new RippleDrawable(ColorStateList.valueOf(0x330E1E45), round(colour, radius), null);
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
