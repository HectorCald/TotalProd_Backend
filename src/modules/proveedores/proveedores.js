const { supabase } = require('../../config/supabase');

class proveedores {

  // Constructor para crear un proveedor
  constructor(data) {
    this.id = data.id;
    this.name = data.name;
    this.phone = data.phone;
    this.description = data.description;
    this.calification = data.calification !== undefined && data.calification !== null
      ? Number(data.calification)
      : 1;
    this.created_at = data.created_at;
    this.branch_id = data.branch_id || data.sucu_id;
    this.sucu_id = this.branch_id;
  }

  static _parseCalification(value, defaultValue = 1) {
    if (value === undefined || value === null || String(value).trim() === '') return defaultValue;
    const normalized = String(value).trim().replace(',', '.');
    const parsed = parseFloat(normalized);
    if (isNaN(parsed) || !isFinite(parsed)) return defaultValue;
    return Math.max(0, Math.min(5, Math.round(parsed)));
  }

  static _normalizeProveedor(row) {
    if (!row) return row;
    return {
      ...row,
      calification: row.calification !== undefined && row.calification !== null ? Number(row.calification) : 1
    };
  }

  // Método para obtener todos los proveedores de una sucursal
  static async getAll(branchId) {
    try {
      if (!branchId) {
        throw new Error('ID de la sucursal es requerido');
      }

      const { data, error } = await supabase
        .from('suppliers')
        .select('*')
        .eq('branch_id', branchId);

      if (error) {
        console.error('Error de Supabase en proveedores.getAll:', error);
        throw new Error(`No se pudo obtener los proveedores: ${error.message}`);
      }

      return (data || []).map(proveedores._normalizeProveedor);
    } catch (error) {
      console.error('Error al obtener los proveedores:', error);
      throw new Error('No se pudo obtener los proveedores');
    }
  }

  // Crear un proveedor
  static async create(proveedorData, branchId) {
    try {
      const dbData = {
        name: proveedorData.name,
        phone: proveedorData.phone || null,
        description: proveedorData.description || null,
        calification: proveedores._parseCalification(proveedorData.calification, 1),
        branch_id: branchId,
      };

      const { data, error } = await supabase
        .from('suppliers')
        .insert([dbData])
        .select();

      if (error) {
        console.error('Error de Supabase en proveedores.create:', error);
        throw new Error('No se pudo crear el proveedor');
      }

      if (data && data.length > 0) {
        return proveedores._normalizeProveedor(data[0]);
      } else {
        throw new Error('No se pudo crear el proveedor');
      }
    } catch (error) {
      console.error('Error al crear el proveedor:', error);
      throw error;
    }
  }

  // Eliminar un proveedor
  static async delete(id) {
    try {
      if (!id) {
        throw new Error('ID del proveedor es requerido');
      }

      const { error } = await supabase
        .from('suppliers')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('Error de Supabase en proveedores.delete:', error);
        throw new Error('No se pudo eliminar el proveedor');
      }

      return true;
    } catch (error) {
      console.error('Error al eliminar el proveedor:', error);
      throw error;
    }
  }

  // Actualizar un proveedor
  static async update(id, proveedorData) {
    try {
      if (!id) {
        throw new Error('ID del proveedor es requerido');
      }

      const dbData = {
        name: proveedorData.name,
        phone: proveedorData.phone || null,
        description: proveedorData.description || null,
        ...(proveedorData.calification !== undefined
          ? { calification: proveedores._parseCalification(proveedorData.calification, 1) }
          : {})
      };

      const { data, error } = await supabase
        .from('suppliers')
        .update(dbData)
        .eq('id', id)
        .select();

      if (error) {
        console.error('Error de Supabase en proveedores.update:', error);
        throw new Error('No se pudo actualizar el proveedor');
      }

      if (data && data.length > 0) {
        return proveedores._normalizeProveedor(data[0]);
      } else {
        throw new Error('No se pudo actualizar el proveedor');
      }
    } catch (error) {
      console.error('Error al actualizar el proveedor:', error);
      throw error;
    }
  }

  // Obtener un proveedor por ID
  static async getById(id) {
    try {
      if (!id) {
        throw new Error('ID del proveedor es requerido');
      }

      const { data, error } = await supabase
        .from('suppliers')
        .select('*')
        .eq('id', id)
        .single();

      if (error) {
        console.error('Error de Supabase en proveedores.getById:', error);
        throw new Error('No se pudo obtener el proveedor');
      }

      if (!data) {
        throw new Error('Proveedor no encontrado');
      }

      return proveedores._normalizeProveedor(data);
    } catch (error) {
      console.error('Error al obtener el proveedor:', error);
      throw error;
    }
  }

  // Contar cuántos productos diferentes se pidieron/compraron a un proveedor según pedidos de acopio
  static async getCantidadProductosByProveedor(proveedorId) {
    try {
      if (!proveedorId) {
        throw new Error('ID del proveedor es requerido');
      }

      const { data, error } = await supabase
        .from('pedidos_acopio')
        .select('producto_acopio_id, gasto:gasto_id!inner(proveedor_id)')
        .eq('gasto.proveedor_id', proveedorId)
        .not('producto_acopio_id', 'is', null);

      if (error) {
        console.error('Error de Supabase en proveedores.getCantidadProductosByProveedor:', error);
        throw new Error(`No se pudo contar los productos del proveedor: ${error.message}`);
      }

      const distinctProductIds = new Set(
        (data || [])
          .map((row) => row.producto_acopio_id)
          .filter(Boolean)
      );

      return {
        cantidad_productos: distinctProductIds.size
      };
    } catch (error) {
      console.error('Error al contar los productos del proveedor:', error);
      throw error;
    }
  }
}

module.exports = proveedores;
