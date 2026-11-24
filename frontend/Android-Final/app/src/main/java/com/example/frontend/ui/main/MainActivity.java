package com.example.frontend.ui.main;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.fragment.app.Fragment;
import androidx.viewpager2.adapter.FragmentStateAdapter;
import androidx.viewpager2.widget.ViewPager2;

import com.example.frontend.R;
import com.example.frontend.data.model.AuthUser;
import com.example.frontend.data.repository.AuthRepository;
import com.example.frontend.databinding.ActivityMainBinding;
import com.example.frontend.ui.audits.AuditsFragment;
import com.example.frontend.ui.dashboard.DashboardFragment;
import com.example.frontend.ui.login.LoginActivity;
import com.example.frontend.ui.nodes.NodesFragment;
import com.example.frontend.ui.realtime.RealtimeFragment;
import com.example.frontend.ui.testcases.TestCasesFragment;
import com.example.frontend.ui.topology.TopologyFragment;

public class MainActivity extends AppCompatActivity {

    private ActivityMainBinding binding;
    private AuthRepository authRepository;

    private Button[] topTabButtons;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        authRepository = AuthRepository.getInstance(this);

        if (!authRepository.isAuthenticated()) {
            goToLogin();
            return;
        }

        binding = ActivityMainBinding.inflate(getLayoutInflater());
        setContentView(binding.getRoot());

        topTabButtons = new Button[]{
                binding.tabDashboard,
                binding.tabTopology,
                binding.tabNodes,
                binding.tabTestCases,
                binding.tabRealtime,
                binding.tabAudits,
                binding.tabEdge
        };

        if (authRepository.isDemoSession()) com.example.frontend.data.realtime.WebSocketManager.getInstance(this).disconnect();
        else com.example.frontend.data.realtime.WebSocketManager.getInstance(this).connect();
        authRepository.getIsAuthenticatedLiveData().observe(this, authenticated -> {
            if (!Boolean.TRUE.equals(authenticated)) goToLogin();
        });
        setupSessionInfo();
        setupViewPager();
        setupNavigation();
        binding.viewPager.setUserInputEnabled(false);
        binding.tvSessionMode.setText(authRepository.isDemoSession()
                ? "Demostración local • Datos de ejemplo • Sin conexión al backend"
                : "Netguard Framework • Framework de Auditoría de Red");
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(binding.getRoot(), (v, insets) -> {
            androidx.core.graphics.Insets bars = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return insets;
        });
    }

    private void setupSessionInfo() {
        AuthUser user = authRepository.getCurrentUser();
        if (user != null && user.getUsername() != null && !user.getUsername().isEmpty()) {
            binding.tvOperatorName.setText(user.getUsername());
            String initial = user.getUsername().substring(0, Math.min(2, user.getUsername().length())).toUpperCase(java.util.Locale.ROOT);
            binding.tvOperatorAvatar.setText(initial);
        } else {
            binding.tvOperatorName.setText("operador");
            binding.tvOperatorAvatar.setText("OP");
        }

        binding.btnLogout.setOnClickListener(v -> {
            com.example.frontend.data.realtime.WebSocketManager.getInstance(this).disconnect();
            com.example.frontend.data.realtime.WebSocketManager.getInstance(this).clearSessionRecords();
            authRepository.logout();
        });
    }

    private void setupViewPager() {
        binding.viewPager.setAdapter(new FragmentStateAdapter(this) {
            @NonNull
            @Override
            public Fragment createFragment(int position) {
                switch (position) {
                    case 0: return new DashboardFragment();
                    case 1: return new TopologyFragment();
                    case 2: return new NodesFragment();
                    case 3: return new TestCasesFragment();
                    case 4: return new RealtimeFragment();
                    case 5: return new AuditsFragment();
                    case 6: return new com.example.frontend.ui.edge.EdgeFragment();
                    default: return new DashboardFragment();
                }
            }

            @Override
            public int getItemCount() {
                return 7;
            }
        });

        binding.viewPager.registerOnPageChangeCallback(new ViewPager2.OnPageChangeCallback() {
            @Override
            public void onPageSelected(int position) {
                super.onPageSelected(position);
                updateTabHighlight(position);

            }
        });
    }

    private void setupNavigation() {
        for (int i = 0; i < topTabButtons.length; i++) {
            final int index = i;
            topTabButtons[i].setOnClickListener(v -> selectTab(index));
        }


    }

    public void selectTab(int index) {
        binding.viewPager.setCurrentItem(index, false);
        topTabButtons[index].getParent().requestChildFocus(topTabButtons[index], topTabButtons[index]);
    }

    private void updateTabHighlight(int position) {
        binding.layoutTopTabs.post(() -> {
            if (binding.layoutTopTabs.getParent() instanceof android.widget.HorizontalScrollView)
                ((android.widget.HorizontalScrollView)binding.layoutTopTabs.getParent()).smoothScrollTo(Math.max(0,topTabButtons[position].getLeft()-12),0);
        });
        for (int i = 0; i < topTabButtons.length; i++) {
            ((com.google.android.material.button.MaterialButton)topTabButtons[i]).setIconTint(android.content.res.ColorStateList.valueOf(Color.parseColor(i == position ? "#67DDEB" : "#A7B7CA")));
            if (i == position) {
                topTabButtons[i].setBackgroundResource(R.drawable.bg_badge_accent);
                topTabButtons[i].setTextColor(Color.parseColor("#67DDEB"));
            } else {
                topTabButtons[i].setBackground(null);
                topTabButtons[i].setTextColor(Color.parseColor("#A7B7CA"));
            }
        }
    }


    private void goToLogin() {
        Intent intent = new Intent(this, LoginActivity.class);
        startActivity(intent);
        finish();
    }
}
