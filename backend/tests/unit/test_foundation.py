"""
Phase 1 Foundation Verification Tests
"""
from app.core.config import settings

def test_settings_loaded():
    assert settings.PROJECT_NAME == "Computing Resource Allocation & Utilization Orchestration System"
    assert settings.TOTAL_CPU_MILLI == 32000
    assert settings.TOTAL_RAM_MIB == 131072
    assert settings.GPU_COUNT == 2
    assert settings.GPU_VRAM_MIB == 16384
    assert settings.HOST_RESERVE_PERCENT == 10

def test_capacity_constants():
    # Verify 10% reserve calculation logic
    cpu_reserve = int(settings.TOTAL_CPU_MILLI * (settings.HOST_RESERVE_PERCENT / 100))
    assert cpu_reserve == 3200
    allocatable_cpu = settings.TOTAL_CPU_MILLI - cpu_reserve
    assert allocatable_cpu == 28800

    ram_reserve = int(settings.TOTAL_RAM_MIB * (settings.HOST_RESERVE_PERCENT / 100))
    assert ram_reserve == 13107
    allocatable_ram = settings.TOTAL_RAM_MIB - ram_reserve
    assert allocatable_ram == 117965
