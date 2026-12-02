import React, { useState, useEffect } from 'react';
import api from '../../../api/axios';
import { toast } from '../../../utils/toast';
import BrokersTable from './components/BrokersTable';

const BrokersMasterPage = () => {
  const [brokers, setBrokers] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchBrokers = async () => {
    try {
      setLoading(true);
      const res = await api.get('/plots/brokers');
      const list = res.data?.data || res.data || [];
      setBrokers(Array.isArray(list) ? list : []);
    } catch {
      toast.error('Failed to load Brokers directory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBrokers();
  }, []);

  return (
    <div className="p-4 md:p-6 bg-slate-50 min-h-screen space-y-6 max-w-7xl mx-auto pb-24">
      <BrokersTable
        brokers={brokers}
        loading={loading}
        fetchBrokers={fetchBrokers}
      />
    </div>
  );
};

export default BrokersMasterPage;
